import { assert, assertEquals, assertStrictEquals } from "@std/assert";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { SignJWT } from "jose";
import { ResultAsync } from "neverthrow";
import { z } from "zod";

import {
	CODEX_TURN_METADATA_KEY,
	CODEX_TURN_METADATA_SOURCE,
	CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
} from "../mcp/protocol.ts";
import {
	type ModelContext,
	type ModelContextResolver,
	ModelContextSchema,
	ModelContextStatus,
} from "../model_context/model_context.ts";
import { createErrorContext } from "../result/result.ts";
import {
	type AuthenticationMiddleware,
	AuthenticationRejection,
	createAuthenticationMiddleware,
	JwtAlgorithm,
} from "./_auth.ts";
import {
	AuthMode,
	type HostedRuntimeConfig,
	type HostedRuntimeConfigInput,
	parseHostedRuntimeConfig,
} from "./_config.ts";
import {
	createConfiguredHostedRequestHandler,
	createHostedRequestHandler,
	HEALTH_PATH,
	HostedProbeStatus,
	MCP_PATH,
	projectHostedFailure,
	READINESS_PATH,
} from "./_handler.ts";
import { HostedRequestIssue } from "./_request.ts";
import { type HostedTelemetryEvent, HostedTelemetryMethod, HostedTelemetryOutcome } from "./_telemetry.ts";

type JsonPrimitive = boolean | number | string | null;
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

const JWT_ISSUER = "https://issuer.example";
const JWT_SECRET = "test-jwt-secret-with-at-least-32-bytes";
const WRONG_JWT_SECRET = "wrong-jwt-secret-with-at-least-32-bytes";
const AUTH_TOKEN = await createJwt();
const PROTOCOL_VERSION = "2025-06-18";
const StatusResponseSchema = z.object({ status: z.nativeEnum(HostedProbeStatus) });
const JsonRpcErrorResponseSchema = z.object({
	error: z.object({
		code: z.number(),
		message: z.string(),
		data: z.object({
			supported: z.array(z.string()).optional(),
		}).passthrough().optional(),
	}),
});
const ToolListResponseSchema = z.object({
	result: z.object({
		tools: z.array(z.object({ name: z.string() })),
	}),
});
const ToolResponseSchema = z.object({
	result: z.object({
		structuredContent: ModelContextSchema,
	}),
});
const ModernCompleteResponseSchema = z.object({
	result: z.object({
		resultType: z.literal("complete"),
		_meta: z.object({
			"io.modelcontextprotocol/serverInfo": z.object({
				name: z.literal("ai-disclosure"),
				version: z.string(),
			}),
		}),
	}).passthrough(),
}).passthrough();
const ModernListResponseSchema = z.object({
	result: z.object({
		tools: z.array(z.object({ name: z.string() }).passthrough()),
		resultType: z.literal("complete"),
		ttlMs: z.literal(0),
		cacheScope: z.literal("private"),
		_meta: z.object({
			"io.modelcontextprotocol/serverInfo": z.object({
				name: z.literal("ai-disclosure"),
				version: z.string(),
			}),
		}),
	}).passthrough(),
}).passthrough();
const ModernCallRequestSchema = z.object({
	method: z.literal("tools/call"),
	params: z.object({
		_meta: z.object({
			"io.modelcontextprotocol/protocolVersion": z.literal("2026-07-28"),
			"io.modelcontextprotocol/clientInfo": z.object({ name: z.string(), version: z.string() }),
			"io.modelcontextprotocol/clientCapabilities": z.object({}).passthrough(),
			[CODEX_TURN_METADATA_KEY]: z.object({
				model: z.string(),
				reasoning_effort: z.string(),
			}).passthrough(),
		}).passthrough(),
	}).passthrough(),
}).passthrough();

Deno.test("hosted failure projection preserves exact response and telemetry contracts", async () => {
	const cases = [
		{
			failure: {
				...createErrorContext(new Error("test authentication failure")),
				rejection: AuthenticationRejection.Required,
			},
			status: 401,
			message: "Authentication required.",
			outcome: HostedTelemetryOutcome.Unauthorized,
			wwwAuthenticate: "Bearer",
		},
		{
			failure: {
				...createErrorContext(new Error("test request failure")),
				issue: HostedRequestIssue.ForbiddenOrigin,
			},
			status: 403,
			message: "Origin is not allowed.",
			outcome: HostedTelemetryOutcome.ForbiddenOrigin,
		},
		{
			failure: {
				...createErrorContext(new Error("test request failure")),
				issue: HostedRequestIssue.InvalidContentLength,
			},
			status: 400,
			message: "Request body is not valid JSON.",
			outcome: HostedTelemetryOutcome.InvalidRequest,
		},
		{
			failure: {
				...createErrorContext(new Error("test request failure")),
				issue: HostedRequestIssue.MissingBody,
			},
			status: 400,
			message: "Request body is not valid JSON.",
			outcome: HostedTelemetryOutcome.InvalidRequest,
		},
		{
			failure: {
				...createErrorContext(new Error("test request failure")),
				issue: HostedRequestIssue.RequestBodyTooLarge,
			},
			status: 413,
			message: "Request body is too large.",
			outcome: HostedTelemetryOutcome.RequestTooLarge,
		},
		{
			failure: {
				...createErrorContext(new Error("test request failure")),
				issue: HostedRequestIssue.TimedOut,
			},
			status: 504,
			message: "Request execution timed out.",
			outcome: HostedTelemetryOutcome.TimedOut,
		},
		{
			failure: {
				...createErrorContext(new Error("test request failure")),
				issue: HostedRequestIssue.ClientCancelled,
			},
			status: 499,
			message: "Client closed the request.",
			outcome: HostedTelemetryOutcome.InvalidRequest,
		},
	] as const;

	for (const projectionCase of cases) {
		const result = projectHostedFailure(projectionCase.failure);
		assertEquals(result.response.status, projectionCase.status);
		assertEquals(
			JsonRpcErrorResponseSchema.parse(await result.response.json()).error.message,
			projectionCase.message,
		);
		assertEquals(result.outcome, projectionCase.outcome);
		assertEquals(result.method, HostedTelemetryMethod.Unknown);
		assertEquals(
			result.response.headers.get("www-authenticate"),
			"wwwAuthenticate" in projectionCase ? projectionCase.wwwAuthenticate : null,
		);
	}
});

Deno.test("hosted handler exposes health checks and rejects stateless session methods", async () => {
	const handler = createTestHandler();

	assertEquals(await responseSnapshot(await handler(new Request(`https://mcp.example${HEALTH_PATH}`))), {
		status: 200,
		body: { status: HostedProbeStatus.Ok },
	});
	assertEquals(await responseSnapshot(await handler(new Request(`https://mcp.example${READINESS_PATH}`))), {
		status: 200,
		body: { status: HostedProbeStatus.Ready },
	});
	assertEquals((await handler(new Request("https://mcp.example/missing"))).status, 404);

	for (const method of ["GET", "DELETE"]) {
		const response = await handler(new Request(`https://mcp.example${MCP_PATH}`, { method }));
		assertEquals(response.status, 405);
		assertEquals(response.headers.get("allow"), "POST");
		assertEquals(response.headers.has("mcp-session-id"), false);
	}
});

Deno.test("hosted handler composes an injected authentication middleware", async () => {
	let middlewareCalls = 0;
	const authenticationMiddleware: AuthenticationMiddleware = (next) => {
		return (request) =>
			ResultAsync.fromSafePromise((async () => {
				middlewareCalls += 1;
				return await next(request);
			})());
	};
	const options = {
		config: parseTestHostedRuntimeConfig({ authMode: AuthMode.None }),
		authenticationMiddleware,
	};
	const handler = createHostedRequestHandler(options);

	const response = await handler(createMcpRequest(createToolCall(1, "model-a", "high"), {
		includeAuthorization: false,
	}));

	assertEquals(response.status, 200);
	assertEquals(middlewareCalls, 1);
});

Deno.test("hosted handler rejects malformed HTTP request metadata", async () => {
	const handler = createTestHandler({ allowedOrigins: "https://allowed.example" });

	assertEquals(
		(await handler(createMcpRequest(createToolCall(1, "model-a", "high"), {
			origin: "not-an-origin",
		}))).status,
		403,
	);
	assertEquals(
		(await handler(
			new Request(`https://mcp.example${MCP_PATH}`, {
				method: "POST",
				headers: {
					...Object.fromEntries(createMcpHeaders()),
					"content-length": "invalid",
				},
				body: "{}",
			}),
		)).status,
		400,
	);
	assertEquals(
		(await handler(
			new Request(`https://mcp.example${MCP_PATH}`, {
				method: "POST",
				headers: createMcpHeaders(),
			}),
		)).status,
		400,
	);
});

Deno.test("hosted handler delegates invalid non-batch JSON-RPC input to the SDK", async () => {
	const events: HostedTelemetryEvent[] = [];
	const handler = createTestHandler({
		telemetry: {
			record(event): void {
				events.push(event);
			},
		},
	});
	const response = await handler(createMcpRequest({ method: "tools/call" }));

	assertEquals(response.status, 400);
	assertEquals(events.map((event) => event.method), [HostedTelemetryMethod.ToolsCall]);
});

Deno.test("hosted handler delegates valid non-MCP JSON values to the SDK", async () => {
	const events: HostedTelemetryEvent[] = [];
	const handler = createTestHandler({
		telemetry: {
			record(event): void {
				events.push(event);
			},
		},
	});
	const response = await handler(
		new Request(`https://mcp.example${MCP_PATH}`, {
			method: "POST",
			headers: createMcpHeaders(),
			body: "1e400",
		}),
	);
	const responseText = await response.text();
	const responseBody = JsonRpcErrorResponseSchema.parse(JSON.parse(responseText));

	assertEquals(response.status, 400);
	assertEquals(responseBody.error.code, -32600);
	assertEquals(responseText.includes("Infinity"), false);
	assertEquals(events.map((event) => event.outcome), [HostedTelemetryOutcome.InvalidRequest]);
});

Deno.test("hosted handler sanitizes unexpected application errors", async () => {
	const unexpectedError = new Error("sensitive middleware failure");
	const reportedErrors: Error[] = [];
	const authenticationMiddleware: AuthenticationMiddleware = (_next) => {
		return (_request) => ResultAsync.fromSafePromise(Promise.reject(unexpectedError));
	};
	const handler = createHostedRequestHandler({
		authenticationMiddleware,
		config: parseTestHostedRuntimeConfig({ authMode: AuthMode.None }),
		reportUnexpectedError(error): void {
			reportedErrors.push(error);
		},
	});

	const response = await handler(createMcpRequest(createToolCall(1, "model-a", "high")));
	assertEquals(response.status, 500);
	assertEquals(JsonRpcErrorResponseSchema.parse(await response.json()).error.message, "Internal server error.");
	assertEquals(reportedErrors.length, 1);
	assertStrictEquals(reportedErrors[0], unexpectedError);
});

Deno.test("hosted handler normalizes a non-Error throw only at the exception boundary", async () => {
	const reportedErrors: Error[] = [];
	const authenticationMiddleware: AuthenticationMiddleware = (_next) => {
		return (_request) => ResultAsync.fromSafePromise(Promise.reject("sensitive non-error rejection"));
	};
	const handler = createHostedRequestHandler({
		authenticationMiddleware,
		config: parseTestHostedRuntimeConfig({ authMode: AuthMode.None }),
		reportUnexpectedError(error): void {
			reportedErrors.push(error);
		},
	});

	const response = await handler(createMcpRequest(createToolCall(1, "model-a", "high")));
	assertEquals(response.status, 500);
	assertEquals(JsonRpcErrorResponseSchema.parse(await response.json()).error.message, "Internal server error.");
	assertEquals(reportedErrors.length, 1);
	const reportedError = reportedErrors[0];
	assert(reportedError !== undefined);
	assertEquals(reportedError.message, "A non-Error value was thrown.");
});

Deno.test("hosted handler preserves delayed legacy resolver failures for the outer exception boundary", async () => {
	const cases: readonly {
		rejection: Error | string | null | undefined;
		expectedReportedMessage: string;
	}[] = [
		{
			rejection: new Error("sensitive provider failure"),
			expectedReportedMessage: "sensitive provider failure",
		},
		{
			rejection: "sensitive non-error provider failure",
			expectedReportedMessage: "A non-Error value was thrown.",
		},
		{
			rejection: null,
			expectedReportedMessage: "A non-Error value was thrown.",
		},
		{
			rejection: undefined,
			expectedReportedMessage: "A non-Error value was thrown.",
		},
	];

	for (const testCase of cases) {
		const events: HostedTelemetryEvent[] = [];
		const reportedErrors: Error[] = [];
		const config = parseTestHostedRuntimeConfig({
			authMode: AuthMode.None,
			requestTimeoutMs: "100",
		});
		const handler = createHostedRequestHandler({
			authenticationMiddleware: createAuthenticationMiddleware(config),
			config,
			resolver: {
				resolve(): Promise<ModelContext> {
					return new Promise((_resolve, reject) => {
						setTimeout(() => reject(testCase.rejection), 0);
					});
				},
			},
			telemetry: {
				record(event): void {
					events.push(event);
				},
			},
			reportUnexpectedError(error): void {
				reportedErrors.push(error);
			},
		});

		const response = await handler(createMcpRequest(createToolCall(1, "model-a", "high"), {
			includeAuthorization: false,
		}));
		const responseText = await response.text();

		assertEquals(response.status, 500);
		assertEquals(
			JsonRpcErrorResponseSchema.parse(JSON.parse(responseText)).error.message,
			"Internal server error.",
		);
		assertEquals(responseText.includes("sensitive"), false);
		assertEquals(events.map((event) => event.outcome), [HostedTelemetryOutcome.InternalError]);
		assertEquals(reportedErrors.length, 1);
		const reportedError = reportedErrors[0];
		assert(reportedError !== undefined);
		assertEquals(reportedError.message, testCase.expectedReportedMessage);
		if (testCase.rejection instanceof Error) {
			assertStrictEquals(reportedError, testCase.rejection);
		}
	}
});

Deno.test("hosted handler preserves unknown verifier failures for the outer exception boundary", async () => {
	const events: HostedTelemetryEvent[] = [];
	const unexpectedError = new Error("sensitive verifier failure");
	const reportedErrors: Error[] = [];
	const config = parseTestHostedRuntimeConfig({
		authMode: AuthMode.Jwt,
		jwtIssuer: JWT_ISSUER,
		jwtSecret: JWT_SECRET,
	});
	const handler = createHostedRequestHandler({
		authenticationMiddleware: createAuthenticationMiddleware(
			config,
			() => Promise.reject(unexpectedError),
		),
		config,
		telemetry: {
			record(event): void {
				events.push(event);
			},
		},
		reportUnexpectedError(error): void {
			reportedErrors.push(error);
		},
	});

	const response = await handler(createMcpRequest(createToolCall(1, "model-a", "high")));
	assertEquals(response.status, 500);
	assertEquals(JsonRpcErrorResponseSchema.parse(await response.json()).error.message, "Internal server error.");
	assertEquals(events.map((event) => event.outcome), [HostedTelemetryOutcome.InternalError]);
	assertEquals(reportedErrors.length, 1);
	assertStrictEquals(reportedErrors[0], unexpectedError);
});

Deno.test("none authentication middleware accepts absent and malformed credentials", async () => {
	const handler = createConfiguredHostedRequestHandler({
		config: parseTestHostedRuntimeConfig({ authMode: AuthMode.None }),
	});

	assertEquals(
		(await handler(createMcpRequest(createToolCall(1, "model-a", "high"), {
			includeAuthorization: false,
		}))).status,
		200,
	);
	assertEquals(
		(await handler(createMcpRequest(createToolCall(2, "model-b", "low"), {
			token: "not-a-jwt",
		}))).status,
		200,
	);
	assertEquals(
		(await handler(createMcpRequest(createToolCall(3, "model-c", "medium"), {
			token: await createJwt({ expiresAt: Math.floor(Date.now() / 1_000) - 1 }),
		}))).status,
		200,
	);
});

Deno.test("hosted handler authenticates and validates Origin before MCP dispatch", async () => {
	const handler = createTestHandler({ allowedOrigins: "https://allowed.example" });
	const toolCall = createMcpRequest(createToolCall(1, "model-a", "high"), {
		includeAuthorization: false,
	});

	assertEquals((await handler(toolCall)).status, 401);
	assertEquals(
		(await handler(createMcpRequest(
			createToolCall(2, "model-a", "high"),
			{ token: "invalid-token-with-at-least-32-characters" },
		))).status,
		401,
	);
	const forbiddenResponse = await handler(createMcpRequest(
		createToolCall(3, "model-a", "high"),
		{ origin: "https://forbidden.example" },
	));
	assertEquals(forbiddenResponse.status, 403);
	assertEquals(forbiddenResponse.headers.get("access-control-allow-origin"), null);

	const allowedResponse = await handler(createMcpRequest(
		createToolCall(4, "model-a", "high"),
		{ origin: "https://allowed.example" },
	));
	assertEquals(allowedResponse.status, 200);
	assertEquals(allowedResponse.headers.get("access-control-allow-origin"), "https://allowed.example");
});

Deno.test("hosted handler returns sanitized failures for invalid JWT classes", async () => {
	const handler = createTestHandler();
	const invalidTokens = [
		"not-a-jwt",
		await createJwt({ algorithm: JwtAlgorithm.Hs384 }),
		await createJwt({ secret: WRONG_JWT_SECRET }),
		await createJwt({ issuer: "https://other-issuer.example" }),
		await createJwt({ issuer: null }),
		await createJwt({ expiresAt: null }),
		await createJwt({ expiresAt: Math.floor(Date.now() / 1_000) - 1 }),
		await createJwt({ invalidExpiration: true }),
	];

	for (const [index, token] of invalidTokens.entries()) {
		const response = await handler(createMcpRequest(createToolCall(index + 1, "model-a", "high"), { token }));
		assertEquals(response.status, 401);
		assertEquals(response.headers.get("www-authenticate"), "Bearer");
		assertEquals(
			JsonRpcErrorResponseSchema.parse(await response.json()).error.message,
			"Authentication required.",
		);
	}
});

Deno.test("hosted handler processes the SDK-native stateless legacy lifecycle", async () => {
	const handler = createTestHandler();
	const initializeResponse = await handler(createMcpRequest({
		jsonrpc: "2.0",
		id: 1,
		method: "initialize",
		params: {
			protocolVersion: PROTOCOL_VERSION,
			capabilities: {},
			clientInfo: { name: "hosted-handler-test", version: "0.1.0" },
		},
	}));
	assertEquals(initializeResponse.status, 200);
	assertEquals(initializeResponse.headers.get("content-type")?.startsWith("text/event-stream"), true);
	assertEquals(initializeResponse.headers.has("mcp-session-id"), false);

	const initializedResponse = await handler(createMcpRequest({
		jsonrpc: "2.0",
		method: "notifications/initialized",
		params: {},
	}));
	assertEquals(initializedResponse.status, 202);

	const toolsResponse = await handler(createMcpRequest({
		jsonrpc: "2.0",
		id: 2,
		method: "tools/list",
		params: {},
	}));
	const toolsBody = await parseMcpResponse(toolsResponse, ToolListResponseSchema);
	assertEquals(toolsResponse.status, 200);
	assertEquals(toolsBody.result.tools.map((tool: { name: string }) => tool.name), [
		CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
	]);

	const toolResponse = await handler(createMcpRequest(createToolCall(3, "gpt-5.6-sol", "high")));
	const toolBody = await parseMcpResponse(toolResponse, ToolResponseSchema);
	assertEquals(toolResponse.status, 200);
	assertEquals(toolResponse.headers.has("mcp-session-id"), false);
	assertEquals(toolBody.result.structuredContent, {
		status: ModelContextStatus.Known,
		model: "gpt-5.6-sol",
		reasoningLevel: "high",
		source: CODEX_TURN_METADATA_SOURCE,
	});
});

Deno.test("hosted handler serves modern discovery, deterministic lists, and request-local tool calls", async () => {
	const handler = createTestHandler();
	const exchanges: RecordedExchange[] = [];
	const client = createModernHostedClient(handler, exchanges);

	try {
		await client.connect(createModernHostedTransport(handler, exchanges));
		const firstTools = await client.listTools();
		const secondTools = await client.listTools();
		assertEquals(firstTools.tools.map((tool) => tool.name), [CURRENT_CODING_AGENT_MODEL_TOOL_NAME]);
		assertEquals(secondTools.tools.map((tool) => tool.name), [CURRENT_CODING_AGENT_MODEL_TOOL_NAME]);

		const toolResult = await client.callTool({
			name: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
			arguments: {},
			_meta: {
				[CODEX_TURN_METADATA_KEY]: {
					model: "modern-model",
					reasoning_effort: "high",
					workspace: "must-not-survive",
				},
			},
		});
		assertEquals(toolResult.structuredContent, {
			status: ModelContextStatus.Known,
			model: "modern-model",
			reasoningLevel: "high",
			source: CODEX_TURN_METADATA_SOURCE,
		});
	} finally {
		await client.close();
	}

	const discover = findExchange(exchanges, "server/discover");
	const lists = exchanges.filter((exchange) => exchange.method === "tools/list");
	const call = findExchange(exchanges, "tools/call");
	assertEquals(discover.responseContentType, "application/json");
	assertEquals(
		ModernCompleteResponseSchema.parse(JSON.parse(discover.responseBody)).result.resultType,
		"complete",
	);
	assertEquals(lists.length, 2);
	for (const exchange of lists) {
		assertEquals(exchange.responseContentType, "application/json");
		const body = ModernListResponseSchema.parse(JSON.parse(exchange.responseBody));
		assertEquals(body.result.tools.map((tool) => tool.name), [CURRENT_CODING_AGENT_MODEL_TOOL_NAME]);
	}
	assertEquals(call.requestHeaders.get("mcp-name"), CURRENT_CODING_AGENT_MODEL_TOOL_NAME);
	ModernCallRequestSchema.parse(JSON.parse(call.requestBody));
	ModernCompleteResponseSchema.parse(JSON.parse(call.responseBody));
});

Deno.test("hosted handler delegates modern routing and version errors to the SDK without execution", async () => {
	let resolutionCount = 0;
	const handler = createTestHandler({
		resolver: {
			resolve(requestContext?: ModelContext): Promise<ModelContext> {
				resolutionCount += 1;
				return Promise.resolve(requestContext ?? unavailableModelContext());
			},
		},
	});
	const exchanges: RecordedExchange[] = [];
	const client = createModernHostedClient(handler, exchanges);
	try {
		await client.connect(createModernHostedTransport(handler, exchanges));
		await client.callTool({
			name: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
			arguments: {},
			_meta: {
				[CODEX_TURN_METADATA_KEY]: {
					model: "routing-test-model",
					reasoning_effort: "high",
				},
			},
		});
	} finally {
		await client.close();
	}
	const call = findExchange(exchanges, "tools/call");
	resolutionCount = 0;

	const invalidRoutingHeaders = [
		(headers: Headers) => headers.delete("mcp-protocol-version"),
		(headers: Headers) => headers.delete("mcp-method"),
		(headers: Headers) => headers.delete("mcp-name"),
		(headers: Headers) => headers.set("mcp-method", "tools/list"),
	];
	for (const invalidateHeaders of invalidRoutingHeaders) {
		const headers = new Headers(call.requestHeaders);
		invalidateHeaders(headers);
		const response = await handler(
			new Request(`https://mcp.example${MCP_PATH}`, {
				method: "POST",
				headers,
				body: call.requestBody,
			}),
		);

		assertEquals(response.status, 400);
		assertEquals(JsonRpcErrorResponseSchema.parse(await response.json()).error.code, -32020);
		assertEquals(resolutionCount, 0);
	}

	const unsupportedHeaders = new Headers(call.requestHeaders);
	unsupportedHeaders.set("mcp-protocol-version", "2099-01-01");
	const unsupported = await handler(
		new Request(`https://mcp.example${MCP_PATH}`, {
			method: "POST",
			headers: unsupportedHeaders,
			body: call.requestBody.replaceAll("2026-07-28", "2099-01-01"),
		}),
	);
	assertEquals(unsupported.status, 400);
	const unsupportedError = JsonRpcErrorResponseSchema.parse(await unsupported.json()).error;
	assertEquals(unsupportedError.code, -32022);
	assertEquals(unsupportedError.data?.supported, ["2026-07-28"]);
	assertEquals(resolutionCount, 0);
});

Deno.test("hosted handler isolates concurrent request metadata", async () => {
	const handler = createTestHandler();
	const responses = await Promise.all([
		handler(createMcpRequest(createToolCall(1, "model-a", "low"))),
		handler(createMcpRequest(createToolCall(2, "model-b", "high"))),
	]);
	const bodies = await Promise.all(
		responses.map(async (response) => await parseMcpResponse(response, ToolResponseSchema)),
	);

	assertEquals([
		bodies[0].result.structuredContent.model,
		bodies[1].result.structuredContent.model,
	], ["model-a", "model-b"]);
	assertEquals([
		bodies[0].result.structuredContent.reasoningLevel,
		bodies[1].result.structuredContent.reasoningLevel,
	], ["low", "high"]);
});

Deno.test("hosted handler isolates concurrent availability telemetry", async () => {
	const bothRequestsStarted = Promise.withResolvers<void>();
	const events: HostedTelemetryEvent[] = [];
	let startedRequests = 0;
	const handler = createTestHandler({
		resolver: {
			async resolve(requestContext?: ModelContext): Promise<ModelContext> {
				startedRequests += 1;
				if (startedRequests === 2) {
					bothRequestsStarted.resolve();
				}
				await bothRequestsStarted.promise;
				return requestContext?.model === "unavailable-model"
					? unavailableModelContext()
					: requestContext ?? unavailableModelContext();
			},
		},
		telemetry: {
			record(event): void {
				events.push(event);
			},
		},
	});

	const responses = await Promise.all([
		handler(createMcpRequest(createToolCall(1, "known-model", "low"))),
		handler(createMcpRequest(createToolCall(2, "unavailable-model", "high"))),
	]);
	const bodies = await Promise.all(
		responses.map(async (response) => await parseMcpResponse(response, ToolResponseSchema)),
	);

	assertEquals(bodies.map((body) => body.result.structuredContent.status), [
		ModelContextStatus.Known,
		ModelContextStatus.Unavailable,
	]);
	assertEquals(
		events.map((event) => event.availability).sort(),
		[
			ModelContextStatus.Known,
			ModelContextStatus.Unavailable,
		].sort(),
	);
	assertEquals(events.every((event) => event.outcome === HostedTelemetryOutcome.Accepted), true);
});

Deno.test("hosted handler isolates concurrent cancellation and successful request state", async () => {
	const successStarted = Promise.withResolvers<void>();
	const releaseSuccess = Promise.withResolvers<void>();
	const events: HostedTelemetryEvent[] = [];
	let cancelledResolverObservedAbort = false;
	const handler = createTestHandler({
		resolver: {
			async resolve(requestContext?: ModelContext, signal?: AbortSignal): Promise<ModelContext> {
				if (requestContext?.model === "cancelled-model") {
					return await new Promise((_resolve, reject) => {
						signal?.addEventListener("abort", () => {
							cancelledResolverObservedAbort = true;
							reject(signal.reason);
						}, { once: true });
					});
				}

				successStarted.resolve();
				await releaseSuccess.promise;
				return requestContext ?? unavailableModelContext();
			},
		},
		telemetry: {
			record(event): void {
				events.push(event);
			},
		},
	});
	const abortController = new AbortController();
	const cancelledResponsePromise = handler(createMcpRequest(
		createToolCall(1, "cancelled-model", "low"),
		{ signal: abortController.signal },
	));
	const successfulResponsePromise = handler(createMcpRequest(createToolCall(2, "successful-model", "high")));
	await successStarted.promise;
	abortController.abort();
	const cancelledResponse = await cancelledResponsePromise;
	releaseSuccess.resolve();
	const successfulResponse = await successfulResponsePromise;
	const successfulBody = await parseMcpResponse(successfulResponse, ToolResponseSchema);

	assertEquals(cancelledResponse.status, 499);
	assertEquals(cancelledResolverObservedAbort, true);
	assertEquals(successfulResponse.status, 200);
	assertEquals(successfulBody.result.structuredContent, {
		status: ModelContextStatus.Known,
		model: "successful-model",
		reasoningLevel: "high",
		source: CODEX_TURN_METADATA_SOURCE,
	});
	assertEquals(
		events.map((event) => ({
			outcome: event.outcome,
			availability: event.availability,
		})),
		[
			{ outcome: HostedTelemetryOutcome.InvalidRequest, availability: undefined },
			{ outcome: HostedTelemetryOutcome.Accepted, availability: ModelContextStatus.Known },
		],
	);
});

Deno.test("hosted handler rejects every JSON-RPC batch without executing elements", async () => {
	let resolutionCount = 0;
	const handler = createTestHandler({
		resolver: {
			resolve(): Promise<ModelContext> {
				resolutionCount += 1;
				return Promise.resolve({
					status: ModelContextStatus.Unavailable,
					model: null,
					reasoningLevel: null,
					source: "none",
					reason: "No model context was available.",
				});
			},
		},
	});
	const response = await handler(createMcpRequest([
		createToolCall(1, "model-a", "low"),
		createToolCall(2, "model-b", "high"),
	]));
	const body = JsonRpcErrorResponseSchema.parse(await response.json());

	assertEquals(response.status, 400);
	assertEquals(body.error.code, -32600);
	assertEquals(resolutionCount, 0);
});

Deno.test("hosted handler enforces request size without application rate limiting", async () => {
	const sizeHandler = createConfiguredHostedRequestHandler({
		config: parseTestHostedRuntimeConfig({
			jwtIssuer: JWT_ISSUER,
			jwtSecret: JWT_SECRET,
			maxRequestBytes: "1024",
		}),
	});

	const oversizedResponse = await sizeHandler(createMcpRequest({
		jsonrpc: "2.0",
		id: 1,
		method: "unsupported/large",
		params: { data: "x".repeat(2_000) },
	}));
	assertEquals(oversizedResponse.status, 413);

	const repeatedRequestHandler = createConfiguredHostedRequestHandler({
		config: parseTestHostedRuntimeConfig({
			jwtIssuer: JWT_ISSUER,
			jwtSecret: JWT_SECRET,
		}),
	});
	for (let requestId = 2; requestId <= 4; requestId += 1) {
		const response = await repeatedRequestHandler(
			createMcpRequest(createToolCall(requestId, `model-${requestId}`, "low")),
		);
		assertEquals(response.status, 200);
		assertEquals(response.headers.has("retry-after"), false);
	}
});

Deno.test("hosted handler times out work and propagates cancellation", async () => {
	let observedCancellation = false;
	const resolver: ModelContextResolver = {
		resolve(_requestContext?: ModelContext, signal?: AbortSignal): Promise<never> {
			return new Promise((_resolve, reject) => {
				signal?.addEventListener("abort", () => {
					observedCancellation = true;
					reject(signal.reason);
				}, { once: true });
			});
		},
	};
	const handler = createConfiguredHostedRequestHandler({
		config: parseTestHostedRuntimeConfig({
			jwtIssuer: JWT_ISSUER,
			jwtSecret: JWT_SECRET,
			requestTimeoutMs: "100",
		}),
		resolver,
	});

	const response = await handler(createMcpRequest(createToolCall(1, "model-a", "high")));
	assertEquals(response.status, 504);
	assertEquals(observedCancellation, true);
});

Deno.test("hosted handler releases request work when the client disconnects", async () => {
	let observedCancellation = false;
	const resolver: ModelContextResolver = {
		resolve(_requestContext?: ModelContext, signal?: AbortSignal): Promise<never> {
			return new Promise((_resolve, reject) => {
				signal?.addEventListener("abort", () => {
					observedCancellation = true;
					reject(signal.reason);
				}, { once: true });
			});
		},
	};
	const handler = createConfiguredHostedRequestHandler({
		config: parseTestHostedRuntimeConfig({
			jwtIssuer: JWT_ISSUER,
			jwtSecret: JWT_SECRET,
		}),
		resolver,
	});
	const abortController = new AbortController();
	const responsePromise = handler(createMcpRequest(
		createToolCall(1, "model-a", "high"),
		{ signal: abortController.signal },
	));
	setTimeout(() => abortController.abort(), 10);

	const response = await responsePromise;
	assertEquals(response.status, 499);
	assertEquals(observedCancellation, true);
});

Deno.test("hosted handler classifies telemetry sentinel collisions as unsupported methods", async () => {
	const events: HostedTelemetryEvent[] = [];
	const handler = createTestHandler({
		telemetry: {
			record(event): void {
				events.push(event);
			},
		},
	});

	const response = await handler(createMcpRequest({
		jsonrpc: "2.0",
		id: 1,
		method: HostedTelemetryMethod.Unknown,
		params: {},
	}));

	assertEquals(response.status, 200);
	assertEquals(events.map((event) => event.method), [HostedTelemetryMethod.Unsupported]);
});

Deno.test("hosted handler sanitizes invalid requests and operational telemetry", async () => {
	const events: HostedTelemetryEvent[] = [];
	const handler = createTestHandler({
		telemetry: {
			record(event): void {
				events.push(event);
			},
		},
	});

	const malformedResponse = await handler(
		new Request(`https://mcp.example${MCP_PATH}`, {
			method: "POST",
			headers: createMcpHeaders(),
			body: "{not-json",
		}),
	);
	assertEquals(malformedResponse.status, 400);

	const unsupportedResponse = await handler(createMcpRequest({
		jsonrpc: "2.0",
		id: 2,
		method: "unsupported/method",
		params: {},
	}));
	assertEquals(unsupportedResponse.status, 200);

	await handler(createMcpRequest(createToolCall(3, "raw-model-must-not-be-logged", "high")));
	const serializedEvents = JSON.stringify(events);
	assertEquals(serializedEvents.includes("raw-model-must-not-be-logged"), false);
	assertEquals(serializedEvents.includes(CODEX_TURN_METADATA_KEY), false);
	assertEquals(serializedEvents.includes("must-not-be-retained"), false);
	assertEquals(events.some((event) => event.availability === ModelContextStatus.Known), true);
	for (const event of events) {
		assertEquals(
			Object.keys(event).every((key) => ["method", "outcome", "latencyMs", "availability"].includes(key)),
			true,
		);
	}
});

type CreateTestHandlerOptions = {
	allowedOrigins?: string;
	resolver?: ModelContextResolver;
	telemetry?: { record(event: HostedTelemetryEvent): void | Promise<void> };
};

function createTestHandler(options: CreateTestHandlerOptions = {}) {
	return createConfiguredHostedRequestHandler({
		config: parseTestHostedRuntimeConfig({
			jwtIssuer: JWT_ISSUER,
			jwtSecret: JWT_SECRET,
			allowedOrigins: options.allowedOrigins,
		}),
		resolver: options.resolver,
		telemetry: options.telemetry,
	});
}

function parseTestHostedRuntimeConfig(input: HostedRuntimeConfigInput): HostedRuntimeConfig {
	const configResult = parseHostedRuntimeConfig(input);
	if (configResult.isErr()) {
		throw new Error("Expected valid hosted test configuration.");
	}
	return configResult.value;
}

type JwtFixtureOptions = {
	algorithm?: JwtAlgorithm;
	expiresAt?: number | null;
	invalidExpiration?: boolean;
	issuer?: string | null;
	secret?: string;
};

async function createJwt(options: JwtFixtureOptions = {}): Promise<string> {
	let token = new SignJWT(options.invalidExpiration === true ? { exp: Number.NaN } : {})
		.setProtectedHeader({ alg: options.algorithm ?? JwtAlgorithm.Hs256 });
	const issuer = options.issuer === undefined ? JWT_ISSUER : options.issuer;
	if (issuer !== null) {
		token = token.setIssuer(issuer);
	}
	const expiresAt = options.expiresAt === undefined ? Math.floor(Date.now() / 1_000) + 3_600 : options.expiresAt;
	if (expiresAt !== null && options.invalidExpiration !== true) {
		token = token.setExpirationTime(expiresAt);
	}
	return await token.sign(new TextEncoder().encode(options.secret ?? JWT_SECRET));
}

function createMcpRequest(
	body: JsonValue,
	options: { token?: string; origin?: string; includeAuthorization?: boolean; signal?: AbortSignal } = {},
): Request {
	return new Request(`https://mcp.example${MCP_PATH}`, {
		method: "POST",
		headers: createMcpHeaders(options),
		body: JSON.stringify(body),
		signal: options.signal,
	});
}

function createMcpHeaders(
	options: { token?: string; origin?: string; includeAuthorization?: boolean } = {},
): Headers {
	const headers = new Headers({
		accept: "application/json, text/event-stream",
		"content-type": "application/json",
		"mcp-protocol-version": PROTOCOL_VERSION,
	});
	if (options.includeAuthorization !== false) {
		headers.set("authorization", `Bearer ${options.token ?? AUTH_TOKEN}`);
	}
	if (options.origin !== undefined) {
		headers.set("origin", options.origin);
	}
	return headers;
}

function createToolCall(id: number, model: string, reasoningEffort?: string) {
	return {
		jsonrpc: "2.0",
		id,
		method: "tools/call",
		params: {
			name: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
			arguments: {},
			_meta: {
				[CODEX_TURN_METADATA_KEY]: {
					model,
					...(reasoningEffort === undefined ? {} : { reasoning_effort: reasoningEffort }),
					session_id: "must-not-be-retained",
				},
			},
		},
	};
}

function unavailableModelContext(): ModelContext {
	return {
		status: ModelContextStatus.Unavailable,
		model: null,
		reasoningLevel: null,
		source: "none",
		reason: "No model context was available.",
	};
}

async function responseSnapshot(
	response: Response,
): Promise<{ status: number; body: z.infer<typeof StatusResponseSchema> }> {
	return {
		status: response.status,
		body: StatusResponseSchema.parse(await response.json()),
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

type RecordedExchange = {
	method: string;
	requestBody: string;
	requestHeaders: Headers;
	responseBody: string;
	responseContentType: string | null;
};

function createModernHostedClient(
	_handler: ReturnType<typeof createTestHandler>,
	_exchanges: RecordedExchange[],
): Client {
	return new Client({
		name: "ai-disclosure-modern-test-client",
		version: "0.1.0",
	}, {
		versionNegotiation: { mode: { pin: "2026-07-28" } },
	});
}

function createModernHostedTransport(
	handler: ReturnType<typeof createTestHandler>,
	exchanges: RecordedExchange[],
): StreamableHTTPClientTransport {
	return new StreamableHTTPClientTransport(new URL(`https://mcp.example${MCP_PATH}`), {
		requestInit: { headers: { authorization: `Bearer ${AUTH_TOKEN}` } },
		fetch: async (input, init) => {
			const request = new Request(input, init);
			const requestBody = await request.clone().text();
			const response = await handler(request);
			exchanges.push({
				method: request.headers.get("mcp-method") ?? "unknown",
				requestBody,
				requestHeaders: new Headers(request.headers),
				responseBody: await response.clone().text(),
				responseContentType: response.headers.get("content-type"),
			});
			return response;
		},
	});
}

function findExchange(exchanges: RecordedExchange[], method: string): RecordedExchange {
	const exchange = exchanges.find((candidate) => candidate.method === method);
	if (exchange === undefined) {
		throw new Error(`Missing recorded MCP exchange for ${method}.`);
	}
	return exchange;
}
