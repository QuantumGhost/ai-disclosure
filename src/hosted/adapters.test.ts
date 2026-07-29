import { assert, assertEquals, assertInstanceOf } from "@std/assert";
import { SignJWT } from "jose";
import { ok } from "neverthrow";
import { z } from "zod";

import { CURRENT_CODING_AGENT_MODEL_TOOL_NAME } from "../mcp/protocol.ts";
import { ModelContextSchema, ModelContextStatus } from "../model_context/model_context.ts";
import type { ErrorContext, Result } from "../result/result.ts";
import { JwtAlgorithm } from "./_auth.ts";
import { parseHostedRuntimeBindings } from "./_bindings.ts";
import {
	AuthMode,
	BooleanEnvironmentValue,
	HostedConfigBinding,
	type HostedConfigFailure,
	HostedConfigIssue,
	HostedConfigSetting,
} from "./_config.ts";
import { MCP_PATH } from "./_handler.ts";
import { parseCloudflareHostedRuntimeConfig, readDenoHostedRuntimeConfig } from "./_runtime_config.ts";
import {
	createJsonTelemetrySink,
	HostedTelemetryMethod,
	HostedTelemetryOutcome,
	type TelemetrySink,
} from "./_telemetry.ts";
import { createCloudflareWorker } from "./cloudflare.ts";
import { createDenoHostedRequestHandler } from "./deno.ts";

type JsonPrimitive = boolean | number | string | null;
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

const JWT_ISSUER = "https://issuer.example";
const JWT_SECRET = "test-jwt-secret-with-at-least-32-bytes";
const JWT_TOKEN = await createJwt();
const BINDINGS: Record<string, string | undefined> = {
	AUTH_MODE: AuthMode.Jwt,
	JWT_ISSUER,
	JWT_SECRET,
	MCP_ALLOWED_ORIGINS: "https://example.com",
	MCP_MAX_REQUEST_BYTES: "32768",
	MCP_REQUEST_TIMEOUT_MS: "2500",
	MCP_TELEMETRY_ENABLED: BooleanEnvironmentValue.False,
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
	assertEquals(
		denoConfig,
		ok({
			authMode: AuthMode.Jwt,
			jwtIssuer: JWT_ISSUER,
			jwtSecret: JWT_SECRET,
			allowedOrigins: ["https://example.com"],
			maxRequestBytes: 32768,
			requestTimeoutMs: 2500,
			telemetryEnabled: false,
		}),
	);
});

Deno.test("hosted bindings apply defaults and reject non-string values", () => {
	assertEquals(
		parseCloudflareHostedRuntimeConfig({
			JWT_ISSUER,
			JWT_SECRET,
		}),
		ok({
			authMode: AuthMode.Jwt,
			jwtIssuer: JWT_ISSUER,
			jwtSecret: JWT_SECRET,
			allowedOrigins: [],
			maxRequestBytes: 65_536,
			requestTimeoutMs: 5_000,
			telemetryEnabled: true,
		}),
	);
	assertHostedConfigFailure(
		parseHostedRuntimeBindings({
			AUTH_MODE: AuthMode.Jwt,
			JWT_ISSUER,
			JWT_SECRET,
			MCP_MAX_REQUEST_BYTES: 65_536,
		}),
		{
			issue: HostedConfigIssue.InvalidBinding,
			binding: HostedConfigBinding.MaxRequestBytes,
		},
	);
	assertHostedConfigFailure(
		parseHostedRuntimeBindings({ MCP_AUTH_TOKEN: "legacy-static-token" }),
		{ issue: HostedConfigIssue.InvalidSetting, setting: HostedConfigSetting.JwtIssuer },
	);
});

Deno.test("none-mode bindings omit JWT and legacy rate-limit settings", () => {
	assertEquals(
		parseHostedRuntimeBindings({
			AUTH_MODE: AuthMode.None,
			JWT_ISSUER: " ",
			JWT_SECRET: "too-short",
			MCP_RATE_LIMIT_REQUESTS: "1",
			MCP_RATE_LIMIT_WINDOW_MS: "1000",
		}),
		ok({
			authMode: AuthMode.None,
			allowedOrigins: [],
			maxRequestBytes: 65_536,
			requestTimeoutMs: 5_000,
			telemetryEnabled: true,
		}),
	);
});

Deno.test("invalid Deno configuration returns a structured factory failure", () => {
	assertHostedConfigFailure(
		createDenoHostedRequestHandler(createEnvironmentReader({ AUTH_MODE: "unsupported" }), NOOP_TELEMETRY),
		{ issue: HostedConfigIssue.InvalidSetting, setting: HostedConfigSetting.AuthMode },
	);
});

Deno.test("invalid Cloudflare configuration fails closed with a sanitized response", async () => {
	const worker = createCloudflareWorker({ telemetry: NOOP_TELEMETRY });
	const response = await worker.fetch(
		createMcpRequest(createToolCall(1)),
		{ AUTH_MODE: "unsupported" },
		TEST_EXECUTION_CONTEXT,
	);

	assertEquals(response.status, 500);
	assertEquals(
		await response.text(),
		JSON.stringify({
			jsonrpc: "2.0",
			error: { code: -32000, message: "Internal server error." },
			id: null,
		}),
	);
});

Deno.test("Deno and Cloudflare adapters expose the same hosted MCP behavior", async () => {
	const denoHandler = createTestDenoHandler({
		get(name: string): string | undefined {
			return BINDINGS[name];
		},
	});
	const cloudflareWorker = createCloudflareWorker({ telemetry: NOOP_TELEMETRY });
	const requestBody = {
		jsonrpc: "2.0",
		id: 1,
		method: "tools/call",
		params: {
			name: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
			arguments: {},
			_meta: {},
		},
	};

	const [denoResponse, cloudflareResponse] = await Promise.all([
		denoHandler(createMcpRequest(requestBody, { token: JWT_TOKEN })),
		cloudflareWorker.fetch(createMcpRequest(requestBody, { token: JWT_TOKEN }), BINDINGS, TEST_EXECUTION_CONTEXT),
	]);
	assertEquals(denoResponse.status, 200);
	assertEquals(cloudflareResponse.status, 200);
	const denoBody = await parseMcpResponse(denoResponse, ToolResponseSchema);
	const cloudflareBody = await parseMcpResponse(cloudflareResponse, ToolResponseSchema);
	assertEquals(denoBody, cloudflareBody);
	assertEquals(denoBody.result.structuredContent.model, null);
});

Deno.test("Deno and Cloudflare adapters default to JWT authentication", async () => {
	const bindings = { JWT_ISSUER, JWT_SECRET };
	const denoHandler = createTestDenoHandler(createEnvironmentReader(bindings));
	const cloudflareWorker = createCloudflareWorker({ telemetry: NOOP_TELEMETRY });
	const requestBody = createToolCall(1);

	const [denoUnauthorized, cloudflareUnauthorized] = await Promise.all([
		denoHandler(createMcpRequest(requestBody)),
		cloudflareWorker.fetch(createMcpRequest(requestBody), bindings, TEST_EXECUTION_CONTEXT),
	]);
	assertEquals([denoUnauthorized.status, cloudflareUnauthorized.status], [401, 401]);
});

Deno.test("Deno and Cloudflare adapters accept credential-free requests in none mode", async () => {
	const bindings = { AUTH_MODE: AuthMode.None };
	const denoHandler = createTestDenoHandler(createEnvironmentReader(bindings));
	const cloudflareWorker = createCloudflareWorker({ telemetry: NOOP_TELEMETRY });
	const requestBody = createToolCall(1);

	const [denoResponse, cloudflareResponse] = await Promise.all([
		denoHandler(createMcpRequest(requestBody, { token: "not-a-jwt" })),
		cloudflareWorker.fetch(
			createMcpRequest(requestBody, { token: "not-a-jwt" }),
			bindings,
			TEST_EXECUTION_CONTEXT,
		),
	]);
	assertEquals([denoResponse.status, cloudflareResponse.status], [200, 200]);
});

Deno.test("Cloudflare adapter composes its default telemetry sink", async () => {
	const worker = createCloudflareWorker();
	const response = await worker.fetch(
		new Request("https://mcp.example/healthz"),
		{
			AUTH_MODE: AuthMode.None,
			MCP_TELEMETRY_ENABLED: BooleanEnvironmentValue.False,
		},
		TEST_EXECUTION_CONTEXT,
	);

	assertEquals(response.status, 200);
});

Deno.test("createJsonTelemetrySink serializes only the normalized telemetry event", () => {
	const lines: string[] = [];
	const sink = createJsonTelemetrySink((line) => lines.push(line));

	sink.record({
		method: HostedTelemetryMethod.ToolsCall,
		outcome: HostedTelemetryOutcome.Accepted,
		latencyMs: 12.5,
		availability: ModelContextStatus.Known,
	});

	assertEquals(lines, [JSON.stringify({
		method: HostedTelemetryMethod.ToolsCall,
		outcome: HostedTelemetryOutcome.Accepted,
		latencyMs: 12.5,
		availability: ModelContextStatus.Known,
	})]);
});

function createEnvironmentReader(bindings: Record<string, string>): { get(name: string): string | undefined } {
	return {
		get(name: string): string | undefined {
			return bindings[name];
		},
	};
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

function createTestDenoHandler(
	environment: { get(name: string): string | undefined },
): (request: Request) => Promise<Response> {
	const handlerResult = createDenoHostedRequestHandler(environment, NOOP_TELEMETRY);
	if (handlerResult.isErr()) {
		throw new Error("Expected valid Deno hosted configuration.");
	}
	return handlerResult.value;
}

function createToolCall(id: number): JsonValue {
	return {
		jsonrpc: "2.0",
		id,
		method: "tools/call",
		params: {
			name: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
			arguments: {},
			_meta: {},
		},
	};
}

function createMcpRequest(body: JsonValue, options: { token?: string } = {}): Request {
	const headers = new Headers({
		accept: "application/json, text/event-stream",
		"content-type": "application/json",
		"mcp-protocol-version": "2025-06-18",
	});
	if (options.token !== undefined) {
		headers.set("authorization", `Bearer ${options.token}`);
	}
	return new Request(`https://mcp.example${MCP_PATH}`, {
		method: "POST",
		headers,
		body: JSON.stringify(body),
	});
}

async function createJwt(): Promise<string> {
	return await new SignJWT({})
		.setProtectedHeader({ alg: JwtAlgorithm.Hs256 })
		.setIssuer(JWT_ISSUER)
		.setExpirationTime(Math.floor(Date.now() / 1_000) + 3_600)
		.sign(new TextEncoder().encode(JWT_SECRET));
}

type FailureRecovery<T extends ErrorContext> = T extends ErrorContext ? Omit<T, keyof ErrorContext> : never;

function assertHostedConfigFailure<T>(
	configResult: Result<T, HostedConfigFailure>,
	expected: FailureRecovery<HostedConfigFailure>,
): void {
	assert(configResult.isErr());
	const { trace, context, ...recovery } = configResult.error;
	assertEquals(recovery, expected);
	assertInstanceOf(trace, Error);
	assert(typeof trace.stack === "string");
	assertEquals(context, []);
}
