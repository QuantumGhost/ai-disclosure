import { assertEquals, assertStringIncludes } from "@std/assert";
import { SignJWT } from "jose";
import { z } from "zod";

import {
	CODEX_TURN_METADATA_KEY,
	CODEX_TURN_METADATA_SOURCE,
	CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
} from "../../src/mcp/protocol.ts";
import {
	ModelContextSchema,
	ModelContextStatus,
	NO_MODEL_CONTEXT_SOURCE,
} from "../../src/model_context/model_context.ts";

type JsonPrimitive = boolean | number | string | null;
type JsonValue = JsonPrimitive | JsonValue[] | JsonObject;
type JsonObject = { [key: string]: JsonValue };

const JWT_ISSUER = "https://integration-issuer.example";
const JWT_SECRET = "integration-jwt-secret-with-at-least-32-bytes";
const JWT_TOKEN = await createJwt(Math.floor(Date.now() / 1_000) + 3_600);
const EXPIRED_JWT_TOKEN = await createJwt(Math.floor(Date.now() / 1_000) - 1);
const ALLOWED_ORIGIN = "https://allowed.example";
const HOSTED_ENVIRONMENT_NAMES = [
	"AUTH_MODE",
	"JWT_ISSUER",
	"JWT_SECRET",
	"MCP_ALLOWED_ORIGINS",
	"MCP_AUTH_TOKEN",
	"MCP_HOST",
	"MCP_MAX_REQUEST_BYTES",
	"MCP_REQUEST_TIMEOUT_MS",
	"MCP_TELEMETRY_ENABLED",
	"PORT",
] as const;
const ToolResponseSchema = z.object({
	result: z.object({
		structuredContent: ModelContextSchema,
	}),
});
const HostedSmokeReportSchema = z.object({
	protocolVersion: z.literal("2026-07-28"),
	samples: z.number(),
	discoveryMs: z.object({
		p50: z.number(),
		p95: z.number(),
	}),
	toolCallMs: z.object({
		p50: z.number(),
		p95: z.number(),
	}),
	scenarios: z.object({
		[ModelContextStatus.Known]: z.literal(ModelContextStatus.Known),
		[ModelContextStatus.UnknownReasoning]: z.literal(ModelContextStatus.UnknownReasoning),
		[ModelContextStatus.Unavailable]: z.literal(ModelContextStatus.Unavailable),
		concurrentIsolation: z.boolean(),
	}),
});

Deno.test("self-hosted Deno entry point serves MCP and shuts down gracefully", async () => {
	await withHostedServer({
		JWT_ISSUER,
		JWT_SECRET,
		MCP_TELEMETRY_ENABLED: "false",
	}, async (port) => {
		const responses = await Promise.all([
			fetchMcp(
				port,
				createToolCall(1, {
					model: "self-hosted-test-model",
					reasoning_effort: "high",
				}),
			),
			fetchMcp(
				port,
				createToolCall(2, {
					model: "unknown-reasoning-model",
				}),
			),
			fetchMcp(port, createToolCall(3)),
			fetchMcp(port, createToolCall(4, "malformed-metadata")),
		]);
		const bodies = await Promise.all(
			responses.map(async (response) => await parseMcpResponse(response, ToolResponseSchema)),
		);

		assertEquals(responses.map((response) => response.status), [200, 200, 200, 200]);
		assertEquals(bodies.map((body) => body.result.structuredContent.status), [
			ModelContextStatus.Known,
			ModelContextStatus.UnknownReasoning,
			ModelContextStatus.Unavailable,
			ModelContextStatus.Unavailable,
		]);
		assertEquals(bodies[0].result.structuredContent.model, "self-hosted-test-model");
		assertEquals(bodies[1].result.structuredContent.reasoningLevel, null);
		assertEquals(bodies[2].result.structuredContent.source, NO_MODEL_CONTEXT_SOURCE);
		assertEquals(bodies[3].result.structuredContent.source, CODEX_TURN_METADATA_SOURCE);
	});
});

Deno.test("self-hosted Deno entry point enforces HTTP security and emits sanitized telemetry", async () => {
	const output = await withHostedServer({
		AUTH_MODE: "jwt",
		JWT_ISSUER,
		JWT_SECRET,
		MCP_ALLOWED_ORIGINS: ALLOWED_ORIGIN,
		MCP_MAX_REQUEST_BYTES: "1024",
		MCP_TELEMETRY_ENABLED: "true",
	}, async (port) => {
		assertEquals((await fetch(`http://127.0.0.1:${port}/readyz`)).status, 200);
		assertEquals((await fetch(`http://127.0.0.1:${port}/missing`)).status, 404);
		assertEquals((await fetch(`http://127.0.0.1:${port}/mcp`)).status, 405);
		assertEquals((await fetch(`http://127.0.0.1:${port}/mcp`, { method: "DELETE" })).status, 405);

		assertEquals((await fetchMcp(port, createToolCall(1), { includeAuthorization: false })).status, 401);
		assertEquals(
			(await fetchMcp(port, createToolCall(2), { token: EXPIRED_JWT_TOKEN })).status,
			401,
		);
		assertEquals((await fetchMcp(port, createToolCall(3), { origin: "not-an-origin" })).status, 403);
		assertEquals((await fetchMcp(port, createToolCall(4), { origin: "https://forbidden.example" })).status, 403);

		const oversizedResponse = await fetchMcp(port, {
			jsonrpc: "2.0",
			id: 5,
			method: "unsupported/large",
			params: { value: "x".repeat(2_000) },
		}, { origin: ALLOWED_ORIGIN });
		assertEquals(oversizedResponse.status, 413);

		const malformedResponse = await fetch(`http://127.0.0.1:${port}/mcp`, {
			method: "POST",
			headers: createMcpHeaders({ origin: ALLOWED_ORIGIN }),
			body: "{malformed-json",
		});
		assertEquals(malformedResponse.status, 400);

		const acceptedResponse = await fetchMcp(port, createToolCall(6), { origin: ALLOWED_ORIGIN });
		assertEquals(acceptedResponse.status, 200);
		assertEquals(acceptedResponse.headers.get("access-control-allow-origin"), ALLOWED_ORIGIN);
		const repeatedResponse = await fetchMcp(port, createToolCall(7), { origin: ALLOWED_ORIGIN });
		assertEquals(repeatedResponse.status, 200);
		assertEquals(repeatedResponse.headers.has("retry-after"), false);
	});

	assertStringIncludes(output.stdout, '"outcome":"unauthorized"');
	assertStringIncludes(output.stdout, '"outcome":"forbidden_origin"');
	assertStringIncludes(output.stdout, '"outcome":"request_too_large"');
	assertStringIncludes(output.stdout, '"outcome":"invalid_request"');
	assertStringIncludes(output.stdout, '"outcome":"accepted"');
	assertEquals(output.stdout.includes("rate_limited"), false);
	assertEquals(output.stdout.includes(JWT_TOKEN), false);
	assertEquals(output.stdout.includes(JWT_SECRET), false);
	assertEquals(output.stdout.includes("malformed-json"), false);
});

Deno.test("self-hosted Deno none mode accepts requests without valid credentials", async () => {
	await withHostedServer({
		AUTH_MODE: "none",
		MCP_TELEMETRY_ENABLED: "false",
	}, async (port) => {
		const credentialFreeResponse = await fetchMcp(port, createToolCall(1), {
			includeAuthorization: false,
		});
		const malformedCredentialResponse = await fetchMcp(port, createToolCall(2), {
			token: "not-a-jwt",
		});

		assertEquals(credentialFreeResponse.status, 200);
		assertEquals(malformedCredentialResponse.status, 200);
	});
});

Deno.test("self-hosted Deno entry point rejects invalid listener ports", async () => {
	const child = new Deno.Command(Deno.execPath(), {
		args: ["run", "--allow-env", "--allow-net", "main.ts", "serve"],
		stdout: "piped",
		stderr: "piped",
		clearEnv: true,
		env: createIsolatedEnvironment({
			AUTH_MODE: "none",
			PORT: "invalid",
		}),
	}).spawn();
	const output = await child.output();

	assertEquals(output.code, 1);
	assertStringIncludes(new TextDecoder().decode(output.stderr), "PORT must be an integer between 0 and 65535.");
});

Deno.test("self-hosted Deno entry point reports invalid hosted configuration before listening", async () => {
	const output = await new Deno.Command(Deno.execPath(), {
		args: ["run", "--allow-env", "--allow-net", "main.ts", "serve"],
		stdout: "piped",
		stderr: "piped",
		clearEnv: true,
		env: createIsolatedEnvironment({
			AUTH_MODE: "unsupported",
			PORT: "0",
		}),
	}).output();

	assertEquals(output.code, 1);
	assertEquals(
		new TextDecoder().decode(output.stderr),
		"Hosted configuration setting authMode is invalid.\n",
	);
});

Deno.test("process entry point rejects unsupported modes before starting a transport", async () => {
	const output = await new Deno.Command(Deno.execPath(), {
		args: ["run", "--allow-env", "--allow-net", "main.ts", "unsupported"],
		stdout: "piped",
		stderr: "piped",
		clearEnv: true,
		env: createIsolatedEnvironment({}),
	}).output();

	assertEquals(output.code, 64);
	assertStringIncludes(
		new TextDecoder().decode(output.stderr),
		"Usage: deno run [permissions] main.ts [stdio|serve]",
	);
});

Deno.test("hosted smoke runner verifies protocol scenarios and reports latency percentiles", async () => {
	await withHostedServer({
		AUTH_MODE: "none",
		MCP_TELEMETRY_ENABLED: "false",
	}, async (port) => {
		const output = await new Deno.Command(Deno.execPath(), {
			args: ["run", "--allow-env", "--allow-net", "src/smoke/hosted.ts"],
			stdout: "piped",
			stderr: "piped",
			clearEnv: true,
			env: createIsolatedEnvironment({
				MCP_SMOKE_ITERATIONS: "3",
				MCP_SMOKE_URL: `http://127.0.0.1:${port}/mcp`,
			}),
		}).output();
		const stderr = new TextDecoder().decode(output.stderr);
		assertEquals(output.code, 0, stderr);

		const report = HostedSmokeReportSchema.parse(JSON.parse(new TextDecoder().decode(output.stdout)));
		assertEquals(report.scenarios, {
			[ModelContextStatus.Known]: ModelContextStatus.Known,
			[ModelContextStatus.UnknownReasoning]: ModelContextStatus.UnknownReasoning,
			[ModelContextStatus.Unavailable]: ModelContextStatus.Unavailable,
			concurrentIsolation: true,
		});
		assertEquals(report.samples, 3);
		assertEquals(report.protocolVersion, "2026-07-28");
		assertEquals(typeof report.discoveryMs.p50, "number");
		assertEquals(typeof report.discoveryMs.p95, "number");
		assertEquals(typeof report.toolCallMs.p50, "number");
		assertEquals(typeof report.toolCallMs.p95, "number");
		assertEquals(JSON.stringify(report).includes(JWT_TOKEN), false);
	});
});

type HostedProcessOutput = {
	stdout: string;
	stderr: string;
};

async function withHostedServer(
	environment: Record<string, string>,
	run: (port: number) => Promise<void>,
): Promise<HostedProcessOutput> {
	const port = reserveLoopbackPort();
	const child = new Deno.Command(Deno.execPath(), {
		args: ["run", "--allow-env", "--allow-net", "main.ts", "serve"],
		stdout: "piped",
		stderr: "piped",
		clearEnv: true,
		env: createIsolatedEnvironment({
			...environment,
			MCP_HOST: "127.0.0.1",
			PORT: String(port),
		}),
	}).spawn();

	let processOutput: Deno.CommandOutput;
	let shutdownError: Error | null = null;
	try {
		await waitForHealth(port);
		await run(port);
	} finally {
		try {
			child.kill("SIGTERM");
		} catch (error) {
			if (!(error instanceof TypeError)) {
				shutdownError = error instanceof Error ? error : new Error("Hosted Deno server shutdown failed.");
			}
		}
		processOutput = await child.output();
	}

	if (shutdownError !== null) {
		throw shutdownError;
	}
	const stderr = new TextDecoder().decode(processOutput.stderr);
	assertEquals(processOutput.code, 0, stderr);
	return {
		stdout: new TextDecoder().decode(processOutput.stdout),
		stderr,
	};
}

function createToolCall(id: number, metadata?: JsonValue) {
	const requestMetadata: JsonObject = {};
	if (metadata !== undefined) {
		requestMetadata[CODEX_TURN_METADATA_KEY] = metadata;
	}
	return {
		jsonrpc: "2.0",
		id,
		method: "tools/call",
		params: {
			name: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
			arguments: {},
			_meta: requestMetadata,
		},
	};
}

function fetchMcp(
	port: number,
	body: JsonValue,
	options: { token?: string; origin?: string; includeAuthorization?: boolean } = {},
): Promise<Response> {
	return fetch(`http://127.0.0.1:${port}/mcp`, {
		method: "POST",
		headers: createMcpHeaders(options),
		body: JSON.stringify(body),
	});
}

async function parseMcpResponse<TSchema extends z.ZodType>(
	response: Response,
	responseSchema: TSchema,
): Promise<z.output<TSchema>> {
	const body = await response.text();
	if (response.headers.get("content-type")?.startsWith("text/event-stream")) {
		const dataLine = body.split("\n").find((line) => line.startsWith("data: "));
		if (dataLine === undefined) {
			throw new Error("MCP SSE response did not contain a data event.");
		}
		return responseSchema.parse(JSON.parse(dataLine.slice("data: ".length)));
	}
	return responseSchema.parse(JSON.parse(body));
}

function createMcpHeaders(
	options: { token?: string; origin?: string; includeAuthorization?: boolean } = {},
): Headers {
	const headers = new Headers({
		accept: "application/json, text/event-stream",
		"content-type": "application/json",
		"mcp-protocol-version": "2025-06-18",
	});
	if (options.includeAuthorization !== false) {
		headers.set("authorization", `Bearer ${options.token ?? JWT_TOKEN}`);
	}
	if (options.origin !== undefined) {
		headers.set("origin", options.origin);
	}
	return headers;
}

async function createJwt(expiresAt: number): Promise<string> {
	return await new SignJWT({})
		.setProtectedHeader({ alg: "HS256" })
		.setIssuer(JWT_ISSUER)
		.setExpirationTime(expiresAt)
		.sign(new TextEncoder().encode(JWT_SECRET));
}

function createIsolatedEnvironment(overrides: Record<string, string>): Record<string, string> {
	const environment = Deno.env.toObject();
	for (const name of HOSTED_ENVIRONMENT_NAMES) {
		delete environment[name];
	}
	return { ...environment, ...overrides };
}

function reserveLoopbackPort(): number {
	const listener = Deno.listen({ hostname: "127.0.0.1", port: 0 });
	const address = listener.addr;
	listener.close();
	if (address.transport !== "tcp") {
		throw new Error("Expected a TCP listener.");
	}
	return address.port;
}

async function waitForHealth(port: number): Promise<void> {
	for (let attempt = 0; attempt < 100; attempt += 1) {
		try {
			const response = await fetch(`http://127.0.0.1:${port}/healthz`);
			if (response.ok) {
				return;
			}
		} catch (error) {
			if (!(error instanceof TypeError)) {
				throw error;
			}
		}
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
	throw new Error("Hosted Deno server did not become healthy.");
}
