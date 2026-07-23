import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { type JSONRPCMessage, JSONRPCMessageSchema } from "@modelcontextprotocol/sdk/types.js";

import {
	createHostedModelContextResolver,
	type ModelContext,
	type ModelContextResolver,
	type ModelContextStatus,
} from "../context.ts";
import { createModelContextServer } from "../server.ts";
import {
	FixedWindowRateLimiter,
	type HostedTelemetryEvent,
	type HostedTelemetryOutcome,
	type RateLimiter,
	type TelemetrySink,
} from "./capabilities.ts";
import type { HostedRuntimeConfig } from "./config.ts";

export const MCP_PATH = "/mcp";
export const HEALTH_PATH = "/healthz";
export const READINESS_PATH = "/readyz";

const SUPPORTED_TELEMETRY_METHODS = new Set([
	"initialize",
	"notifications/initialized",
	"tools/list",
	"tools/call",
]);
const McpRequestBodySchema = JSONRPCMessageSchema.or(JSONRPCMessageSchema.array());

type McpRequestBody = JSONRPCMessage | JSONRPCMessage[];

export type HostedRequestHandlerOptions = {
	config: HostedRuntimeConfig;
	resolver?: ModelContextResolver;
	rateLimiter?: RateLimiter;
	telemetry?: TelemetrySink;
};

export type HostedRequestHandler = (request: Request) => Promise<Response>;

type ParsedMcpRequest = {
	body: McpRequestBody;
	method: string;
};

type JsonResponseBody =
	| { status: "ok" | "ready" }
	| {
		jsonrpc: "2.0";
		error: {
			code: number;
			message: string;
		};
		id: null;
	};

type HandlerResult = {
	response: Response;
	outcome: HostedTelemetryOutcome;
	availability?: ModelContextStatus;
};

export function createHostedRequestHandler(options: HostedRequestHandlerOptions): HostedRequestHandler {
	const resolver = options.resolver ?? createHostedModelContextResolver();
	const rateLimiter = options.rateLimiter ?? new FixedWindowRateLimiter({
		requests: options.config.rateLimitRequests,
		windowMs: options.config.rateLimitWindowMs,
	});
	const expectedTokenDigest = digestToken(options.config.authToken);

	return async (request: Request): Promise<Response> => {
		const requestUrl = new URL(request.url);

		if (request.method === "GET" && requestUrl.pathname === HEALTH_PATH) {
			return jsonResponse({ status: "ok" });
		}

		if (request.method === "GET" && requestUrl.pathname === READINESS_PATH) {
			return jsonResponse({ status: "ready" });
		}

		if (requestUrl.pathname !== MCP_PATH) {
			return jsonErrorResponse(404, "Not found.");
		}

		if (request.method !== "POST") {
			return jsonErrorResponse(405, "Method not allowed.", { allow: "POST" });
		}

		return await handleMcpPost({
			request,
			config: options.config,
			resolver,
			rateLimiter,
			telemetry: options.telemetry,
			expectedTokenDigest: await expectedTokenDigest,
		});
	};
}

type HandleMcpPostOptions = {
	request: Request;
	config: HostedRuntimeConfig;
	resolver: ModelContextResolver;
	rateLimiter: RateLimiter;
	telemetry?: TelemetrySink;
	expectedTokenDigest: Uint8Array;
};

async function handleMcpPost(options: HandleMcpPostOptions): Promise<Response> {
	const startedAt = performance.now();
	let telemetryMethod = "unknown";
	let server: ReturnType<typeof createModelContextServer> | undefined;
	const requestAbortController = new AbortController();
	let timedOut = false;
	const timeoutId = setTimeout(() => {
		timedOut = true;
		requestAbortController.abort(new DOMException("Hosted MCP request timed out.", "TimeoutError"));
	}, options.config.requestTimeoutMs);
	const abortFromClient = () => requestAbortController.abort(requestAbortReason(options.request.signal));
	options.request.signal.addEventListener("abort", abortFromClient, { once: true });

	let handlerResult: HandlerResult;
	try {
		const origin = validateOrigin(options.request.headers.get("origin"), options.config.allowedOrigins);
		if (!origin.allowed) {
			handlerResult = {
				response: jsonErrorResponse(403, "Origin is not allowed."),
				outcome: "forbidden_origin",
			};
			return await finalizeResponse(handlerResult, startedAt, telemetryMethod, options, null);
		}

		const authorization = await authenticateRequest(
			options.request.headers.get("authorization"),
			options.expectedTokenDigest,
		);
		if (!authorization.authenticated) {
			handlerResult = {
				response: jsonErrorResponse(401, "Authentication required.", {
					"www-authenticate": "Bearer",
				}),
				outcome: "unauthorized",
			};
			return await finalizeResponse(handlerResult, startedAt, telemetryMethod, options, origin.value);
		}

		const declaredLength = parseContentLength(options.request.headers.get("content-length"));
		if (declaredLength !== null && declaredLength > options.config.maxRequestBytes) {
			handlerResult = {
				response: jsonErrorResponse(413, "Request body is too large."),
				outcome: "request_too_large",
			};
			return await finalizeResponse(handlerResult, startedAt, telemetryMethod, options, origin.value);
		}

		const rateLimitDecision = await options.rateLimiter.check(authorization.identity);
		if (!rateLimitDecision.allowed) {
			handlerResult = {
				response: jsonErrorResponse(429, "Request rate limit exceeded.", {
					"retry-after": String(rateLimitDecision.retryAfterSeconds ?? 1),
				}),
				outcome: "rate_limited",
			};
			return await finalizeResponse(handlerResult, startedAt, telemetryMethod, options, origin.value);
		}

		const controlledRequest = new Request(options.request, {
			signal: requestAbortController.signal,
		});
		const parsedRequest = await readMcpRequest(controlledRequest, options.config.maxRequestBytes);
		telemetryMethod = parsedRequest.method;

		let availability: ModelContextStatus | undefined;
		const requestResolver: ModelContextResolver = {
			async resolve(requestContext?: ModelContext, signal?: AbortSignal) {
				const modelContext = await options.resolver.resolve(requestContext, signal);
				availability = modelContext.status;
				return modelContext;
			},
		};

		server = createModelContextServer({
			resolver: requestResolver,
			includeResource: false,
		});
		const transport = new WebStandardStreamableHTTPServerTransport({
			sessionIdGenerator: undefined,
			enableJsonResponse: true,
		});
		await server.connect(transport);

		const transportResponse = await raceWithAbort<Response>(
			transport.handleRequest(controlledRequest, { parsedBody: parsedRequest.body }),
			requestAbortController.signal,
		);
		handlerResult = {
			response: transportResponse,
			outcome: classifyTransportOutcome(transportResponse),
			availability,
		};
	} catch (error) {
		if (timedOut) {
			handlerResult = {
				response: jsonErrorResponse(504, "Request execution timed out."),
				outcome: "timed_out",
			};
		} else if (options.request.signal.aborted) {
			handlerResult = {
				response: jsonErrorResponse(499, "Client closed the request."),
				outcome: "invalid_request",
			};
		} else if (error instanceof RequestBodyTooLargeError) {
			handlerResult = {
				response: jsonErrorResponse(413, "Request body is too large."),
				outcome: "request_too_large",
			};
		} else if (
			error instanceof SyntaxError || error instanceof InvalidContentLengthError ||
			error instanceof InvalidMcpRequestError
		) {
			handlerResult = {
				response: jsonErrorResponse(400, "Request body is not valid JSON."),
				outcome: "invalid_request",
			};
		} else {
			handlerResult = {
				response: jsonErrorResponse(500, "Internal server error."),
				outcome: "internal_error",
			};
		}
	} finally {
		clearTimeout(timeoutId);
		options.request.signal.removeEventListener("abort", abortFromClient);
		if (server !== undefined) {
			await server.close();
		}
	}

	return await finalizeResponse(
		handlerResult,
		startedAt,
		telemetryMethod,
		options,
		options.request.headers.get("origin"),
	);
}

async function finalizeResponse(
	result: HandlerResult,
	startedAt: number,
	method: string,
	options: HandleMcpPostOptions,
	allowedOrigin: string | null,
): Promise<Response> {
	if (options.config.telemetryEnabled && options.telemetry !== undefined) {
		const event: HostedTelemetryEvent = {
			method,
			outcome: result.outcome,
			latencyMs: Math.max(0, performance.now() - startedAt),
			...(result.availability === undefined ? {} : { availability: result.availability }),
		};
		await options.telemetry.record(event);
	}

	return withCors(result.response, allowedOrigin);
}

async function authenticateRequest(
	authorizationHeader: string | null,
	expectedTokenDigest: Uint8Array,
): Promise<{ authenticated: false } | { authenticated: true; identity: string }> {
	if (authorizationHeader === null || !authorizationHeader.startsWith("Bearer ")) {
		return { authenticated: false };
	}

	const suppliedToken = authorizationHeader.slice("Bearer ".length);
	if (suppliedToken.length === 0) {
		return { authenticated: false };
	}

	const suppliedTokenDigest = await digestToken(suppliedToken);
	if (!equalBytes(suppliedTokenDigest, expectedTokenDigest)) {
		return { authenticated: false };
	}

	return {
		authenticated: true,
		identity: toHex(suppliedTokenDigest),
	};
}

async function digestToken(token: string): Promise<Uint8Array> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
	return new Uint8Array(digest);
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
	if (left.length !== right.length) {
		return false;
	}

	let difference = 0;
	for (let index = 0; index < left.length; index += 1) {
		difference |= left[index] ^ right[index];
	}
	return difference === 0;
}

function toHex(bytes: Uint8Array): string {
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function validateOrigin(
	originHeader: string | null,
	allowedOrigins: string[],
): { allowed: boolean; value: string | null } {
	if (originHeader === null) {
		return { allowed: true, value: null };
	}

	try {
		const normalizedOrigin = new URL(originHeader).origin;
		return {
			allowed: normalizedOrigin === originHeader && allowedOrigins.includes(normalizedOrigin),
			value: normalizedOrigin,
		};
	} catch (_error) {
		return { allowed: false, value: null };
	}
}

function parseContentLength(contentLengthHeader: string | null): number | null {
	if (contentLengthHeader === null) {
		return null;
	}
	if (!/^\d+$/.test(contentLengthHeader)) {
		throw new InvalidContentLengthError();
	}
	return Number(contentLengthHeader);
}

async function readMcpRequest(request: Request, maxRequestBytes: number): Promise<ParsedMcpRequest> {
	if (request.body === null) {
		throw new SyntaxError("Missing request body.");
	}

	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let totalBytes = 0;
	try {
		while (true) {
			const nextChunk = await reader.read();
			if (nextChunk.done) {
				break;
			}
			totalBytes += nextChunk.value.byteLength;
			if (totalBytes > maxRequestBytes) {
				throw new RequestBodyTooLargeError();
			}
			chunks.push(nextChunk.value);
		}
	} finally {
		reader.releaseLock();
	}

	const requestBytes = new Uint8Array(totalBytes);
	let offset = 0;
	for (const chunk of chunks) {
		requestBytes.set(chunk, offset);
		offset += chunk.byteLength;
	}

	const parsedBody = McpRequestBodySchema.safeParse(JSON.parse(new TextDecoder().decode(requestBytes)));
	if (!parsedBody.success) {
		throw new InvalidMcpRequestError();
	}
	return {
		body: parsedBody.data,
		method: readTelemetryMethod(parsedBody.data),
	};
}

function readTelemetryMethod(body: McpRequestBody): string {
	if (Array.isArray(body) || !("method" in body)) {
		return "unknown";
	}

	const method = body.method;
	return typeof method === "string" && SUPPORTED_TELEMETRY_METHODS.has(method) ? method : "unsupported";
}

function classifyTransportOutcome(response: Response): HostedTelemetryOutcome {
	return response.status >= 200 && response.status < 300 ? "accepted" : "invalid_request";
}

function raceWithAbort<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
	if (signal.aborted) {
		return Promise.reject(requestAbortReason(signal));
	}

	return Promise.race([
		operation,
		new Promise<T>((_resolve, reject) => {
			signal.addEventListener("abort", () => reject(requestAbortReason(signal)), { once: true });
		}),
	]);
}

function requestAbortReason(signal: AbortSignal): DOMException {
	if (signal.reason instanceof DOMException) {
		return signal.reason;
	}
	if (signal.reason instanceof Error) {
		return new DOMException(signal.reason.message, "AbortError");
	}
	return new DOMException("Client closed the request.", "AbortError");
}

function withCors(response: Response, allowedOrigin: string | null): Response {
	if (allowedOrigin === null) {
		return response;
	}

	const headers = new Headers(response.headers);
	headers.set("access-control-allow-origin", allowedOrigin);
	headers.append("vary", "Origin");
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
}

function jsonResponse(body: JsonResponseBody, init: ResponseInit = {}): Response {
	const headers = new Headers(init.headers);
	headers.set("content-type", "application/json");
	return new Response(JSON.stringify(body), { ...init, headers });
}

function jsonErrorResponse(status: number, message: string, headers?: HeadersInit): Response {
	return jsonResponse({
		jsonrpc: "2.0",
		error: {
			code: -32000,
			message,
		},
		id: null,
	}, { status, headers });
}

class RequestBodyTooLargeError extends Error {}

class InvalidContentLengthError extends Error {}

class InvalidMcpRequestError extends Error {}
