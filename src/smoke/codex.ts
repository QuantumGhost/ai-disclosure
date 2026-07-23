import { z } from "zod";
import { ModelContextStatus } from "../model_context/model_context.ts";
import {
	buildCodexSmokeArgs,
	CODEX_SMOKE_SERVERS,
	type CodexSmokeScenario,
	CodexSmokeScenarioSchema,
	CodexSmokeServer,
	extractCodexSmokeResults,
	rewriteCodexSmokeRequest,
} from "./_codex.ts";
import { JsonValueSchema } from "./_json.ts";

const SmokeConfigSchema = z.object({
	targetUrl: z.string().url().refine((value) => {
		const protocol = new URL(value).protocol;
		return protocol === "http:" || protocol === "https:";
	}, "MCP_SMOKE_URL must use http or https."),
	authToken: z.string().min(1).optional(),
	model: z.string().min(1).default("gpt-5.6-sol"),
	reasoningEffort: z.string().min(1).default("high"),
	codexBin: z.string().min(1).default("codex"),
	timeoutMs: z.coerce.number().int().positive().default(120_000),
});
if (import.meta.main) {
	const config = SmokeConfigSchema.parse({
		targetUrl: Deno.env.get("MCP_SMOKE_URL"),
		authToken: Deno.env.get("MCP_AUTH_TOKEN"),
		model: Deno.env.get("CODEX_SMOKE_MODEL"),
		reasoningEffort: Deno.env.get("CODEX_SMOKE_REASONING_EFFORT"),
		codexBin: Deno.env.get("CODEX_SMOKE_BIN"),
		timeoutMs: Deno.env.get("CODEX_SMOKE_TIMEOUT_MS"),
	});
	const cwd = Deno.cwd();
	const codexHome = `${cwd}/temp/codex`;
	await requireIsolatedCodexHome(codexHome);

	const proxy = Deno.serve({
		hostname: "127.0.0.1",
		port: 0,
		onListen() {},
	}, (request) => proxyCodexRequest(request, config.targetUrl));
	const proxyAddress = proxy.addr;
	if (proxyAddress.transport !== "tcp") {
		throw new Error("Codex smoke proxy did not start with a TCP listener.");
	}
	const startedAt = performance.now();

	try {
		const command = new Deno.Command(config.codexBin, {
			args: buildCodexSmokeArgs({
				cwd,
				model: config.model,
				reasoningEffort: config.reasoningEffort,
				proxyBaseUrl: `http://127.0.0.1:${proxyAddress.port}`,
				bearerTokenEnvironmentVariable: config.authToken === undefined ? undefined : "MCP_AUTH_TOKEN",
			}),
			cwd,
			env: createCodexEnvironment(codexHome, config.authToken),
			stdout: "piped",
			stderr: "piped",
			signal: AbortSignal.timeout(config.timeoutMs),
		});
		const output = await command.output();
		const stdout = new TextDecoder().decode(output.stdout);
		const stderr = new TextDecoder().decode(output.stderr);
		if (!output.success) {
			throw new Error(`Codex smoke client exited with code ${output.code}: ${summarizeFailure(stderr)}`);
		}

		const results = extractCodexSmokeResults(stdout);
		assertCodexSmokeResults(results, config.model, config.reasoningEffort);
		console.log(JSON.stringify(
			{
				target: new URL(config.targetUrl).origin,
				client: "codex",
				isolatedHome: "temp/codex",
				model: config.model,
				reasoningEffort: config.reasoningEffort,
				durationMs: round(performance.now() - startedAt),
				scenarios: Object.fromEntries(CODEX_SMOKE_SERVERS.map((server) => [server, results[server]])),
			},
			null,
			2,
		));
	} finally {
		await proxy.shutdown();
	}
}

async function requireIsolatedCodexHome(codexHome: string): Promise<void> {
	try {
		const auth = await Deno.stat(`${codexHome}/auth.json`);
		if (!auth.isFile) {
			throw new Error("auth.json is not a file.");
		}
	} catch (error) {
		if (error instanceof Deno.errors.NotFound) {
			throw new Error("Isolated Codex authentication is missing at temp/codex/auth.json.");
		}
		throw error;
	}
}

function createCodexEnvironment(codexHome: string, authToken: string | undefined): Record<string, string> {
	const environment = Deno.env.toObject();
	delete environment.MCP_AUTH_TOKEN;
	const noProxy = [environment.NO_PROXY, environment.no_proxy, "127.0.0.1", "localhost"]
		.filter((value): value is string => value !== undefined && value !== "")
		.join(",");
	const authenticationEnvironment: Record<string, string> = {};
	if (authToken !== undefined) {
		authenticationEnvironment.MCP_AUTH_TOKEN = authToken;
	}
	return {
		...environment,
		...authenticationEnvironment,
		CODEX_HOME: codexHome,
		NO_PROXY: noProxy,
		no_proxy: noProxy,
	};
}

async function proxyCodexRequest(request: Request, targetUrl: string): Promise<Response> {
	const scenario = readScenario(request.url);
	if (scenario === null) {
		return new Response("Not Found", { status: 404 });
	}

	const headers = new Headers(request.headers);
	headers.delete("connection");
	headers.delete("content-length");
	headers.delete("host");
	let body: string | undefined;
	if (request.method !== "GET" && request.method !== "HEAD") {
		const originalBody = await request.text();
		body = rewriteJsonBody(originalBody, scenario);
	}

	const upstream = await fetch(targetUrl, {
		method: request.method,
		headers,
		body,
		redirect: "manual",
	});
	const responseHeaders = new Headers(upstream.headers);
	responseHeaders.delete("content-encoding");
	responseHeaders.delete("content-length");
	return new Response(upstream.body, {
		status: upstream.status,
		statusText: upstream.statusText,
		headers: responseHeaders,
	});
}

function readScenario(requestUrl: string): CodexSmokeScenario | null {
	const scenario = new URL(requestUrl).pathname.split("/").filter(Boolean)[0];
	const parsed = CodexSmokeScenarioSchema.safeParse(scenario);
	return parsed.success ? parsed.data : null;
}

function rewriteJsonBody(body: string, scenario: CodexSmokeScenario): string {
	if (body === "") {
		return body;
	}
	try {
		const payload = JsonValueSchema.parse(JSON.parse(body));
		return JSON.stringify(rewriteCodexSmokeRequest(payload, scenario));
	} catch {
		return body;
	}
}

function assertCodexSmokeResults(
	results: ReturnType<typeof extractCodexSmokeResults>,
	expectedModel: string,
	expectedReasoningEffort: string,
): void {
	const known = results[CodexSmokeServer.HostedKnown];
	if (
		known.status !== ModelContextStatus.Known || known.model !== expectedModel ||
		known.reasoningLevel !== expectedReasoningEffort
	) {
		throw new Error("Codex known-context smoke result did not match the configured model and reasoning effort.");
	}

	const unknown = results[CodexSmokeServer.HostedUnknown];
	if (
		unknown.status !== ModelContextStatus.UnknownReasoning || unknown.model !== expectedModel ||
		unknown.reasoningLevel !== null
	) {
		throw new Error("Codex unknown-context smoke result did not preserve only the configured model.");
	}

	const unavailable = results[CodexSmokeServer.HostedUnavailable];
	if (
		unavailable.status !== ModelContextStatus.Unavailable || unavailable.model !== null ||
		unavailable.reasoningLevel !== null
	) {
		throw new Error("Codex unavailable-context smoke result unexpectedly retained model context.");
	}
}

function summarizeFailure(stderr: string): string {
	const lines = stderr.split("\n").map((line) => line.trim()).filter(Boolean);
	return lines.slice(-8).join(" | ") || "no stderr output";
}

function round(value: number): number {
	return Math.round(value * 1_000) / 1_000;
}
