import { assertEquals, assertStringIncludes } from "@std/assert";
import { z } from "zod";

import { ModelContextSchema } from "../context.ts";
import type { JsonObject, JsonValue } from "../json.ts";

const AUTH_TOKEN = "integration-token-with-at-least-32-characters";
const ALLOWED_ORIGIN = "https://allowed.example";
const ToolResponseSchema = z.object({
	result: z.object({
		structuredContent: ModelContextSchema,
	}),
});
const HostedSmokeReportSchema = z.object({
	samples: z.number(),
	initializeMs: z.object({
		p50: z.number(),
		p95: z.number(),
	}),
	toolCallMs: z.object({
		p50: z.number(),
		p95: z.number(),
	}),
	scenarios: z.object({
		known: z.literal("known"),
		unknown: z.literal("unknown"),
		unavailable: z.literal("unavailable"),
		concurrentIsolation: z.boolean(),
	}),
});

Deno.test("self-hosted Deno entry point serves MCP and shuts down gracefully", async () => {
	await withHostedServer({
		MCP_AUTH_TOKEN: AUTH_TOKEN,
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
			responses.map(async (response) => ToolResponseSchema.parse(await response.json())),
		);

		assertEquals(responses.map((response) => response.status), [200, 200, 200, 200]);
		assertEquals(bodies.map((body) => body.result.structuredContent.status), [
			"known",
			"unknown",
			"unavailable",
			"unavailable",
		]);
		assertEquals(bodies[0].result.structuredContent.model, "self-hosted-test-model");
		assertEquals(bodies[1].result.structuredContent.reasoningLevel, null);
		assertEquals(bodies[2].result.structuredContent.source, "none");
		assertEquals(bodies[3].result.structuredContent.source, "request:x-codex-turn-metadata");
	});
});

Deno.test("self-hosted Deno entry point enforces HTTP security and emits sanitized telemetry", async () => {
	const output = await withHostedServer({
		MCP_ALLOWED_ORIGINS: ALLOWED_ORIGIN,
		MCP_AUTH_TOKEN: AUTH_TOKEN,
		MCP_MAX_REQUEST_BYTES: "1024",
		MCP_RATE_LIMIT_REQUESTS: "2",
		MCP_RATE_LIMIT_WINDOW_MS: "60000",
		MCP_TELEMETRY_ENABLED: "true",
	}, async (port) => {
		assertEquals((await fetch(`http://127.0.0.1:${port}/readyz`)).status, 200);
		assertEquals((await fetch(`http://127.0.0.1:${port}/missing`)).status, 404);
		assertEquals((await fetch(`http://127.0.0.1:${port}/mcp`)).status, 405);
		assertEquals((await fetch(`http://127.0.0.1:${port}/mcp`, { method: "DELETE" })).status, 405);

		assertEquals((await fetchMcp(port, createToolCall(1), { includeAuthorization: false })).status, 401);
		assertEquals(
			(await fetchMcp(port, createToolCall(2), { token: "invalid-token-with-at-least-32-characters" })).status,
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
		assertEquals((await fetchMcp(port, createToolCall(7), { origin: ALLOWED_ORIGIN })).status, 429);
	});

	assertStringIncludes(output.stdout, '"outcome":"unauthorized"');
	assertStringIncludes(output.stdout, '"outcome":"forbidden_origin"');
	assertStringIncludes(output.stdout, '"outcome":"request_too_large"');
	assertStringIncludes(output.stdout, '"outcome":"invalid_request"');
	assertStringIncludes(output.stdout, '"outcome":"accepted"');
	assertStringIncludes(output.stdout, '"outcome":"rate_limited"');
	assertEquals(output.stdout.includes(AUTH_TOKEN), false);
	assertEquals(output.stdout.includes("malformed-json"), false);
});

Deno.test("self-hosted Deno entry point rejects invalid listener ports", async () => {
	const child = new Deno.Command("deno", {
		args: ["run", "--allow-env", "--allow-net", "main.ts", "serve"],
		stdout: "piped",
		stderr: "piped",
		env: {
			MCP_AUTH_TOKEN: AUTH_TOKEN,
			PORT: "invalid",
		},
	}).spawn();
	const output = await child.output();

	assertEquals(output.code, 1);
	assertStringIncludes(new TextDecoder().decode(output.stderr), "PORT must be an integer between 0 and 65535.");
});

Deno.test("process entry point rejects unsupported modes before starting a transport", async () => {
	const output = await new Deno.Command("deno", {
		args: ["run", "--allow-env", "--allow-net", "main.ts", "unsupported"],
		stdout: "piped",
		stderr: "piped",
		env: {
			MCP_AUTH_TOKEN: AUTH_TOKEN,
		},
	}).output();

	assertEquals(output.code, 64);
	assertStringIncludes(
		new TextDecoder().decode(output.stderr),
		"Usage: deno run [permissions] main.ts [stdio|serve]",
	);
});

Deno.test("hosted smoke runner verifies protocol scenarios and reports latency percentiles", async () => {
	await withHostedServer({
		MCP_AUTH_TOKEN: AUTH_TOKEN,
		MCP_TELEMETRY_ENABLED: "false",
	}, async (port) => {
		const output = await new Deno.Command("deno", {
			args: ["run", "--allow-env", "--allow-net", "src/smoke/hosted.ts"],
			stdout: "piped",
			stderr: "piped",
			env: {
				MCP_AUTH_TOKEN: AUTH_TOKEN,
				MCP_SMOKE_ITERATIONS: "3",
				MCP_SMOKE_URL: `http://127.0.0.1:${port}/mcp`,
			},
		}).output();
		const stderr = new TextDecoder().decode(output.stderr);
		assertEquals(output.code, 0, stderr);

		const report = HostedSmokeReportSchema.parse(JSON.parse(new TextDecoder().decode(output.stdout)));
		assertEquals(report.scenarios, {
			known: "known",
			unknown: "unknown",
			unavailable: "unavailable",
			concurrentIsolation: true,
		});
		assertEquals(report.samples, 3);
		assertEquals(typeof report.initializeMs.p50, "number");
		assertEquals(typeof report.initializeMs.p95, "number");
		assertEquals(typeof report.toolCallMs.p50, "number");
		assertEquals(typeof report.toolCallMs.p95, "number");
		assertEquals(JSON.stringify(report).includes(AUTH_TOKEN), false);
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
	const child = new Deno.Command("deno", {
		args: ["run", "--allow-env", "--allow-net", "main.ts", "serve"],
		stdout: "piped",
		stderr: "piped",
		env: {
			...environment,
			MCP_HOST: "127.0.0.1",
			PORT: String(port),
		},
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
		requestMetadata["x-codex-turn-metadata"] = metadata;
	}
	return {
		jsonrpc: "2.0",
		id,
		method: "tools/call",
		params: {
			name: "get_coding_agent_model_context",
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

function createMcpHeaders(
	options: { token?: string; origin?: string; includeAuthorization?: boolean } = {},
): Headers {
	const headers = new Headers({
		accept: "application/json, text/event-stream",
		"content-type": "application/json",
		"mcp-protocol-version": "2025-06-18",
	});
	if (options.includeAuthorization !== false) {
		headers.set("authorization", `Bearer ${options.token ?? AUTH_TOKEN}`);
	}
	if (options.origin !== undefined) {
		headers.set("origin", options.origin);
	}
	return headers;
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
