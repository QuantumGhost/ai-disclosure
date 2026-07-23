import { assertEquals, assertThrows } from "@std/assert";
import { z } from "zod";

import { ModelContextSchema } from "../context.ts";
import type { JsonValue } from "../json.ts";
import { createJsonTelemetrySink, type TelemetrySink } from "./capabilities.ts";
import { parseHostedRuntimeBindings } from "./bindings.ts";
import { createCloudflareWorker, parseCloudflareHostedRuntimeConfig } from "./cloudflare.ts";
import { createDenoHostedRequestHandler, readDenoHostedRuntimeConfig } from "./deno.ts";
import { MCP_PATH } from "./handler.ts";

const AUTH_TOKEN = "test-token-with-at-least-32-characters";
const BINDINGS: Record<string, string | undefined> = {
	MCP_AUTH_TOKEN: AUTH_TOKEN,
	MCP_ALLOWED_ORIGINS: "https://example.com",
	MCP_MAX_REQUEST_BYTES: "32768",
	MCP_REQUEST_TIMEOUT_MS: "2500",
	MCP_RATE_LIMIT_REQUESTS: "12",
	MCP_RATE_LIMIT_WINDOW_MS: "30000",
	MCP_TELEMETRY_ENABLED: "false",
	CODEX_MODEL: "hosting-model-must-be-ignored",
	CODEX_REASONING_LEVEL: "hosting-reasoning-must-be-ignored",
};
const NOOP_TELEMETRY: TelemetrySink = {
	record(): void {},
};
const TEST_EXECUTION_CONTEXT = {
	waitUntil(_promise: Promise<void>): void {},
	passThroughOnException(): void {},
};
const ToolResponseSchema = z.object({
	result: z.object({
		structuredContent: ModelContextSchema,
	}),
});

Deno.test("Deno and Cloudflare bindings produce identical hosted runtime configuration", () => {
	const denoConfig = readDenoHostedRuntimeConfig({
		get(name: string): string | undefined {
			return BINDINGS[name];
		},
	});
	const cloudflareConfig = parseCloudflareHostedRuntimeConfig(BINDINGS);

	assertEquals(denoConfig, cloudflareConfig);
	assertEquals(denoConfig, {
		authToken: AUTH_TOKEN,
		allowedOrigins: ["https://example.com"],
		maxRequestBytes: 32768,
		requestTimeoutMs: 2500,
		rateLimitRequests: 12,
		rateLimitWindowMs: 30000,
		telemetryEnabled: false,
	});
});

Deno.test("hosted bindings apply defaults and reject non-string values", () => {
	assertEquals(
		parseCloudflareHostedRuntimeConfig({
			MCP_AUTH_TOKEN: AUTH_TOKEN,
		}),
		{
			authToken: AUTH_TOKEN,
			allowedOrigins: [],
			maxRequestBytes: 65_536,
			requestTimeoutMs: 5_000,
			rateLimitRequests: 60,
			rateLimitWindowMs: 60_000,
			telemetryEnabled: true,
		},
	);
	assertThrows(
		() =>
			parseHostedRuntimeBindings({
				MCP_AUTH_TOKEN: AUTH_TOKEN,
				MCP_MAX_REQUEST_BYTES: 65_536,
			}),
		TypeError,
		"MCP_MAX_REQUEST_BYTES must be a string.",
	);
});

Deno.test("Deno and Cloudflare adapters expose the same hosted MCP behavior", async () => {
	const denoHandler = createDenoHostedRequestHandler({
		get(name: string): string | undefined {
			return BINDINGS[name];
		},
	}, NOOP_TELEMETRY);
	const cloudflareWorker = createCloudflareWorker({ telemetry: NOOP_TELEMETRY });
	const requestBody = {
		jsonrpc: "2.0",
		id: 1,
		method: "tools/call",
		params: {
			name: "get_coding_agent_model_context",
			arguments: {},
			_meta: {},
		},
	};

	const [denoResponse, cloudflareResponse] = await Promise.all([
		denoHandler(createMcpRequest(requestBody)),
		cloudflareWorker.fetch(createMcpRequest(requestBody), BINDINGS, TEST_EXECUTION_CONTEXT),
	]);
	assertEquals(denoResponse.status, 200);
	assertEquals(cloudflareResponse.status, 200);
	const denoBody = ToolResponseSchema.parse(await denoResponse.json());
	const cloudflareBody = ToolResponseSchema.parse(await cloudflareResponse.json());
	assertEquals(denoBody, cloudflareBody);
	assertEquals(denoBody.result.structuredContent.model, null);
});

Deno.test("Cloudflare adapter composes its default telemetry sink", async () => {
	const worker = createCloudflareWorker();
	const response = await worker.fetch(
		new Request("https://mcp.example/healthz"),
		{
			MCP_AUTH_TOKEN: AUTH_TOKEN,
			MCP_TELEMETRY_ENABLED: "false",
		},
		TEST_EXECUTION_CONTEXT,
	);

	assertEquals(response.status, 200);
});

Deno.test("createJsonTelemetrySink serializes only the normalized telemetry event", () => {
	const lines: string[] = [];
	const sink = createJsonTelemetrySink((line) => lines.push(line));

	sink.record({
		method: "tools/call",
		outcome: "accepted",
		latencyMs: 12.5,
		availability: "known",
	});

	assertEquals(lines, [JSON.stringify({
		method: "tools/call",
		outcome: "accepted",
		latencyMs: 12.5,
		availability: "known",
	})]);
});

function createMcpRequest(body: JsonValue): Request {
	return new Request(`https://mcp.example${MCP_PATH}`, {
		method: "POST",
		headers: {
			accept: "application/json, text/event-stream",
			authorization: `Bearer ${AUTH_TOKEN}`,
			"content-type": "application/json",
			"mcp-protocol-version": "2025-06-18",
		},
		body: JSON.stringify(body),
	});
}
