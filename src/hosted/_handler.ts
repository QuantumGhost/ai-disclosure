import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { type JSONRPCMessage, JSONRPCMessageSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import {
	createHostedModelContextResolver,
	type ModelContext,
	type ModelContextResolver,
	type ModelContextStatus,
} from "../model_context/model_context.ts";
import { createModelContextServer } from "../mcp/server.ts";
import {
	type AuthenticationMiddleware,
	AuthenticationRequiredError,
	createAuthenticationMiddleware,
} from "./_auth.ts";
import {
	type HostedTelemetryEvent,
	HostedTelemetryMethod,
	HostedTelemetryOutcome,
	type TelemetrySink,
} from "./_telemetry.ts";
import type { HostedRuntimeConfig } from "./_config.ts";

export const MCP_PATH = "/mcp";
export const HEALTH_PATH = "/healthz";
export const READINESS_PATH = "/readyz";

export enum HostedProbeStatus {
	Ok = "ok",
	Ready = "ready",
}

const SUPPORTED_HOSTED_TELEMETRY_METHODS = new Set<HostedTelemetryMethod>([
	HostedTelemetryMethod.Initialize,
	HostedTelemetryMethod.NotificationsInitialized,
	HostedTelemetryMethod.ToolsList,
	HostedTelemetryMethod.ToolsCall,
]);
const SupportedHostedTelemetryMethodSchema = z.nativeEnum(HostedTelemetryMethod).refine((method) =>
	SUPPORTED_HOSTED_TELEMETRY_METHODS.has(method)
);
const McpRequestBodySchema = JSONRPCMessageSchema.or(JSONRPCMessageSchema.array());

type McpRequestBody = JSONRPCMessage | JSONRPCMessage[];

type HostedRequestHandlerOptions = {
	authenticationMiddleware: AuthenticationMiddleware;
	config: HostedRuntimeConfig;
	resolver?: ModelContextResolver;
	telemetry?: TelemetrySink;
};

type ConfiguredHostedRequestHandlerOptions = Omit<HostedRequestHandlerOptions, "authenticationMiddleware">;

export type HostedRequestHandler = (request: Request) => Promise<Response>;

type ParsedMcpRequest = {
	body: McpRequestBody;
	method: HostedTelemetryMethod;
};

type JsonResponseBody =
	| { status: HostedProbeStatus }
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
	method: HostedTelemetryMethod;
	availability?: ModelContextStatus;
};

type AuthenticatedMcpPostHandler = (request: Request) => Promise<HandlerResult>;

export function createConfiguredHostedRequestHandler(
	options: ConfiguredHostedRequestHandlerOptions,
): HostedRequestHandler {
	return createHostedRequestHandler({
		...options,
		authenticationMiddleware: createAuthenticationMiddleware(options.config),
	});
}

export function createHostedRequestHandler(options: HostedRequestHandlerOptions): HostedRequestHandler {
	const resolver = options.resolver ?? createHostedModelContextResolver();
	const authenticatedMcpPost = options.authenticationMiddleware((request) =>
		handleAuthenticatedMcpPost({
			request,
			config: options.config,
			resolver,
		})
	);

	return async (request: Request): Promise<Response> => {
		const requestUrl = new URL(request.url);

		if (request.method === "GET" && requestUrl.pathname === HEALTH_PATH) {
			return jsonResponse({ status: HostedProbeStatus.Ok });
		}

		if (request.method === "GET" && requestUrl.pathname === READINESS_PATH) {
			return jsonResponse({ status: HostedProbeStatus.Ready });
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
			authenticatedMcpPost,
			telemetry: options.telemetry,
		});
	};
}

type HandleMcpPostOptions = {
	request: Request;
	config: HostedRuntimeConfig;
	authenticatedMcpPost: AuthenticatedMcpPostHandler;
	telemetry?: TelemetrySink;
};

async function handleMcpPost(options: HandleMcpPostOptions): Promise<Response> {
	const startedAt = performance.now();
	const requestAbortController = new AbortController();
	let timedOut = false;
	const timeoutId = setTimeout(() => {
		timedOut = true;
		requestAbortController.abort(new DOMException("Hosted MCP request timed out.", "TimeoutError"));
	}, options.config.requestTimeoutMs);
	const abortFromClient = () => requestAbortController.abort(requestAbortReason(options.request.signal));
	options.request.signal.addEventListener("abort", abortFromClient, { once: true });

	let handlerResult: HandlerResult;
	let allowedOrigin: string | null = null;
	try {
		const origin = validateOrigin(options.request.headers.get("origin"), options.config.allowedOrigins);
		if (!origin.allowed) {
			handlerResult = {
				response: jsonErrorResponse(403, "Origin is not allowed."),
				outcome: HostedTelemetryOutcome.ForbiddenOrigin,
				method: HostedTelemetryMethod.Unknown,
			};
		} else {
			allowedOrigin = origin.value;
			const controlledRequest = new Request(options.request, {
				signal: requestAbortController.signal,
			});
			handlerResult = await options.authenticatedMcpPost(controlledRequest);
		}
	} catch (error) {
		if (timedOut) {
			handlerResult = {
				response: jsonErrorResponse(504, "Request execution timed out."),
				outcome: HostedTelemetryOutcome.TimedOut,
				method: HostedTelemetryMethod.Unknown,
			};
		} else if (options.request.signal.aborted) {
			handlerResult = {
				response: jsonErrorResponse(499, "Client closed the request."),
				outcome: HostedTelemetryOutcome.InvalidRequest,
				method: HostedTelemetryMethod.Unknown,
			};
		} else if (error instanceof AuthenticationRequiredError) {
			handlerResult = {
				response: jsonErrorResponse(401, "Authentication required.", {
					"www-authenticate": "Bearer",
				}),
				outcome: HostedTelemetryOutcome.Unauthorized,
				method: HostedTelemetryMethod.Unknown,
			};
		} else if (error instanceof RequestBodyTooLargeError) {
			handlerResult = {
				response: jsonErrorResponse(413, "Request body is too large."),
				outcome: HostedTelemetryOutcome.RequestTooLarge,
				method: HostedTelemetryMethod.Unknown,
			};
		} else if (
			error instanceof SyntaxError || error instanceof InvalidContentLengthError ||
			error instanceof InvalidMcpRequestError
		) {
			handlerResult = {
				response: jsonErrorResponse(400, "Request body is not valid JSON."),
				outcome: HostedTelemetryOutcome.InvalidRequest,
				method: HostedTelemetryMethod.Unknown,
			};
		} else {
			handlerResult = {
				response: jsonErrorResponse(500, "Internal server error."),
				outcome: HostedTelemetryOutcome.InternalError,
				method: HostedTelemetryMethod.Unknown,
			};
		}
	} finally {
		clearTimeout(timeoutId);
		options.request.signal.removeEventListener("abort", abortFromClient);
	}

	return await finalizeResponse(handlerResult, startedAt, options, allowedOrigin);
}

type HandleAuthenticatedMcpPostOptions = {
	request: Request;
	config: HostedRuntimeConfig;
	resolver: ModelContextResolver;
};

async function handleAuthenticatedMcpPost(options: HandleAuthenticatedMcpPostOptions): Promise<HandlerResult> {
	const declaredLength = parseContentLength(options.request.headers.get("content-length"));
	if (declaredLength !== null && declaredLength > options.config.maxRequestBytes) {
		return {
			response: jsonErrorResponse(413, "Request body is too large."),
			outcome: HostedTelemetryOutcome.RequestTooLarge,
			method: HostedTelemetryMethod.Unknown,
		};
	}

	const parsedRequest = await readMcpRequest(options.request, options.config.maxRequestBytes);
	let availability: ModelContextStatus | undefined;
	const requestResolver: ModelContextResolver = {
		async resolve(requestContext?: ModelContext, signal?: AbortSignal) {
			const modelContext = await options.resolver.resolve(requestContext, signal);
			availability = modelContext.status;
			return modelContext;
		},
	};

	const server = createModelContextServer({
		resolver: requestResolver,
		includeResource: false,
	});
	try {
		const transport = new WebStandardStreamableHTTPServerTransport({
			sessionIdGenerator: undefined,
			enableJsonResponse: true,
		});
		await server.connect(transport);
		const transportResponse = await raceWithAbort<Response>(
			transport.handleRequest(options.request, { parsedBody: parsedRequest.body }),
			options.request.signal,
		);
		return {
			response: transportResponse,
			outcome: classifyTransportOutcome(transportResponse),
			method: parsedRequest.method,
			availability,
		};
	} finally {
		await server.close();
	}
}

async function finalizeResponse(
	result: HandlerResult,
	startedAt: number,
	options: HandleMcpPostOptions,
	allowedOrigin: string | null,
): Promise<Response> {
	if (options.config.telemetryEnabled && options.telemetry !== undefined) {
		const event: HostedTelemetryEvent = {
			method: result.method,
			outcome: result.outcome,
			latencyMs: Math.max(0, performance.now() - startedAt),
			...(result.availability === undefined ? {} : { availability: result.availability }),
		};
		await options.telemetry.record(event);
	}

	return withCors(result.response, allowedOrigin);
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

function readTelemetryMethod(body: McpRequestBody): HostedTelemetryMethod {
	if (Array.isArray(body) || !("method" in body)) {
		return HostedTelemetryMethod.Unknown;
	}

	const method = SupportedHostedTelemetryMethodSchema.safeParse(body.method);
	return method.success ? method.data : HostedTelemetryMethod.Unsupported;
}

function classifyTransportOutcome(response: Response): HostedTelemetryOutcome {
	return response.status >= 200 && response.status < 300
		? HostedTelemetryOutcome.Accepted
		: HostedTelemetryOutcome.InvalidRequest;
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
