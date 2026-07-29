import { createMcpHandler, type McpHttpHandler } from "@modelcontextprotocol/server";
import { err, ok } from "neverthrow";
import { z } from "zod";

import {
	createHostedModelContextResolver,
	type ModelContext,
	type ModelContextResolver,
	type ModelContextStatus,
} from "../model_context/model_context.ts";
import { createModelContextServer } from "../mcp/server.ts";
import type { Result, ResultAsync } from "../result/result.ts";
import {
	type AuthenticationFailure,
	type AuthenticationMiddleware,
	AuthenticationRejection,
	createAuthenticationMiddleware,
} from "./_auth.ts";
import {
	type HostedTelemetryEvent,
	HostedTelemetryMethod,
	HostedTelemetryOutcome,
	type TelemetrySink,
} from "./_telemetry.ts";
import type { HostedRuntimeConfig } from "./_config.ts";
import {
	createHostedRequestFailure,
	type HostedRequestFailure,
	HostedRequestIssue,
	parseContentLength,
	raceWithAbort,
	readAbortFailure,
	readMcpRequest,
	requestAbortReason,
	validateOrigin,
} from "./_request.ts";

export const MCP_PATH = "/mcp";
export const HEALTH_PATH = "/healthz";
export const READINESS_PATH = "/readyz";

const UnexpectedErrorSchema = z.instanceof(Error);
const INTERNAL_REQUEST_ID_HEADER = "x-ai-disclosure-request-id";
const NON_ERROR_REJECTION_MESSAGE = "A non-Error value was thrown.";

export enum HostedProbeStatus {
	Ok = "ok",
	Ready = "ready",
}

type HostedRequestHandlerOptions = {
	authenticationMiddleware: AuthenticationMiddleware;
	config: HostedRuntimeConfig;
	resolver?: ModelContextResolver;
	telemetry?: TelemetrySink;
	reportUnexpectedError?: (error: Error) => void;
};

type ConfiguredHostedRequestHandlerOptions = Omit<HostedRequestHandlerOptions, "authenticationMiddleware">;

export type HostedRequestHandler = (request: Request) => Promise<Response>;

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

export type HandlerResult = {
	response: Response;
	outcome: HostedTelemetryOutcome;
	method: HostedTelemetryMethod;
	availability?: ModelContextStatus;
};

type AuthenticatedMcpPostHandler = (
	request: Request,
) => ResultAsync<Result<HandlerResult, HostedRequestFailure>, AuthenticationFailure>;

type RequestAvailabilityTracker = {
	availability?: ModelContextStatus;
	unexpectedError?: Error;
};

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
	const availabilityByRequestId = new Map<string, RequestAvailabilityTracker>();
	const mcpHandler = createMcpHandler(
		(context) => {
			const requestId = context.requestInfo?.headers.get(INTERNAL_REQUEST_ID_HEADER);
			const tracker = requestId === null || requestId === undefined
				? undefined
				: availabilityByRequestId.get(requestId);
			const requestResolver: ModelContextResolver = {
				async resolve(requestContext?: ModelContext, signal?: AbortSignal) {
					try {
						const modelContext = await resolver.resolve(requestContext, signal);
						if (tracker !== undefined) {
							tracker.availability = modelContext.status;
						}
						return modelContext;
					} catch (error) {
						const parsedError = UnexpectedErrorSchema.safeParse(error);
						const unexpectedError = parsedError.success
							? parsedError.data
							: new Error(NON_ERROR_REJECTION_MESSAGE);
						if (tracker !== undefined) {
							tracker.unexpectedError = unexpectedError;
						}
						throw unexpectedError;
					}
				},
			};
			return createModelContextServer({
				resolver: requestResolver,
				includeResource: false,
			});
		},
		{ legacy: "stateless", responseMode: "json" },
	);
	const authenticatedMcpPost = options.authenticationMiddleware((request) =>
		handleAuthenticatedMcpPost({
			request,
			config: options.config,
			mcpHandler,
			availabilityByRequestId,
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
			reportUnexpectedError: options.reportUnexpectedError,
		});
	};
}

type HandleMcpPostOptions = {
	request: Request;
	config: HostedRuntimeConfig;
	authenticatedMcpPost: AuthenticatedMcpPostHandler;
	telemetry?: TelemetrySink;
	reportUnexpectedError?: (error: Error) => void;
};

async function handleMcpPost(options: HandleMcpPostOptions): Promise<Response> {
	const startedAt = performance.now();
	const requestAbortController = new AbortController();
	const timeoutId = setTimeout(() => {
		requestAbortController.abort(new DOMException("Hosted MCP request timed out.", "TimeoutError"));
	}, options.config.requestTimeoutMs);
	const abortFromClient = () => requestAbortController.abort(requestAbortReason(options.request.signal));
	options.request.signal.addEventListener("abort", abortFromClient, { once: true });
	if (options.request.signal.aborted) {
		abortFromClient();
	}

	let handlerResult: HandlerResult;
	let allowedOrigin: string | null = null;
	try {
		const originResult = validateOrigin(options.request.headers.get("origin"), options.config.allowedOrigins);
		if (originResult.isErr()) {
			handlerResult = projectHostedFailure(originResult.error);
		} else {
			allowedOrigin = originResult.value;
			const controlledRequest = new Request(options.request, {
				signal: requestAbortController.signal,
			});
			const authenticationResult = await options.authenticatedMcpPost(controlledRequest);
			handlerResult = requestAbortController.signal.aborted
				? projectHostedFailure(readAbortFailure(requestAbortController.signal))
				: consumeAuthenticationResult(authenticationResult);
		}
	} catch (error) {
		if (requestAbortController.signal.aborted) {
			handlerResult = projectHostedFailure(readAbortFailure(requestAbortController.signal));
		} else {
			reportCaughtError(error, options.reportUnexpectedError);
			handlerResult = {
				response: createHostedInternalErrorResponse(),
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

function consumeAuthenticationResult(
	authenticationResult: Result<Result<HandlerResult, HostedRequestFailure>, AuthenticationFailure>,
): HandlerResult {
	if (authenticationResult.isErr()) {
		return projectHostedFailure(authenticationResult.error);
	}
	return authenticationResult.value.isErr()
		? projectHostedFailure(authenticationResult.value.error)
		: authenticationResult.value.value;
}

export function projectHostedFailure(
	failure: AuthenticationFailure | HostedRequestFailure,
): HandlerResult {
	if ("rejection" in failure) {
		switch (failure.rejection) {
			case AuthenticationRejection.Required:
				return {
					response: jsonErrorResponse(401, "Authentication required.", {
						"www-authenticate": "Bearer",
					}),
					outcome: HostedTelemetryOutcome.Unauthorized,
					method: HostedTelemetryMethod.Unknown,
				};
		}
	}

	switch (failure.issue) {
		case HostedRequestIssue.ForbiddenOrigin:
			return {
				response: jsonErrorResponse(403, "Origin is not allowed."),
				outcome: HostedTelemetryOutcome.ForbiddenOrigin,
				method: HostedTelemetryMethod.Unknown,
			};
		case HostedRequestIssue.RequestBodyTooLarge:
			return {
				response: jsonErrorResponse(413, "Request body is too large."),
				outcome: HostedTelemetryOutcome.RequestTooLarge,
				method: HostedTelemetryMethod.Unknown,
			};
		case HostedRequestIssue.TimedOut:
			return {
				response: jsonErrorResponse(504, "Request execution timed out."),
				outcome: HostedTelemetryOutcome.TimedOut,
				method: HostedTelemetryMethod.Unknown,
			};
		case HostedRequestIssue.ClientCancelled:
			return {
				response: jsonErrorResponse(499, "Client closed the request."),
				outcome: HostedTelemetryOutcome.InvalidRequest,
				method: HostedTelemetryMethod.Unknown,
			};
		case HostedRequestIssue.InvalidContentLength:
		case HostedRequestIssue.MissingBody:
			return {
				response: jsonErrorResponse(400, "Request body is not valid JSON."),
				outcome: HostedTelemetryOutcome.InvalidRequest,
				method: HostedTelemetryMethod.Unknown,
			};
	}
}

type HandleAuthenticatedMcpPostOptions = {
	request: Request;
	config: HostedRuntimeConfig;
	mcpHandler: McpHttpHandler;
	availabilityByRequestId: Map<string, RequestAvailabilityTracker>;
};

async function handleAuthenticatedMcpPost(
	options: HandleAuthenticatedMcpPostOptions,
): Promise<Result<HandlerResult, HostedRequestFailure>> {
	if (options.request.signal.aborted) {
		return err(readAbortFailure(options.request.signal));
	}
	const declaredLengthResult = parseContentLength(options.request.headers.get("content-length"));
	if (declaredLengthResult.isErr()) {
		return err(declaredLengthResult.error);
	}
	if (declaredLengthResult.value !== null && declaredLengthResult.value > options.config.maxRequestBytes) {
		return err(createHostedRequestFailure(HostedRequestIssue.RequestBodyTooLarge));
	}

	const parsedRequestResult = await readMcpRequest(options.request, options.config.maxRequestBytes);
	if (parsedRequestResult.isErr()) {
		return err(parsedRequestResult.error);
	}
	const parsedRequest = parsedRequestResult.value;
	if (parsedRequest.isBatch) {
		return ok({
			response: jsonRpcProtocolErrorResponse(400, -32600, "JSON-RPC batches are not supported."),
			outcome: HostedTelemetryOutcome.InvalidRequest,
			method: HostedTelemetryMethod.Unknown,
		});
	}
	if (parsedRequest.isModern && parsedRequest.request.headers.get("mcp-protocol-version") === null) {
		return ok({
			response: jsonRpcProtocolErrorResponse(
				400,
				-32020,
				"Bad Request: the modern MCP request is missing the required MCP-Protocol-Version header.",
			),
			outcome: HostedTelemetryOutcome.InvalidRequest,
			method: parsedRequest.method,
		});
	}
	const requestId = crypto.randomUUID();
	parsedRequest.request.headers.set(INTERNAL_REQUEST_ID_HEADER, requestId);
	const tracker: RequestAvailabilityTracker = {};
	options.availabilityByRequestId.set(requestId, tracker);
	try {
		const handlerResult = await raceWithAbort<Response>(
			options.mcpHandler.fetch(parsedRequest.request),
			options.request.signal,
		);
		if (handlerResult.isErr()) {
			return err(handlerResult.error);
		}
		if (tracker.unexpectedError !== undefined) {
			throw tracker.unexpectedError;
		}
		const transportResponse = await bufferTransportResponse(handlerResult.value, options.request.signal);
		if (transportResponse.isErr()) {
			return err(transportResponse.error);
		}
		if (tracker.unexpectedError !== undefined) {
			throw tracker.unexpectedError;
		}
		return ok({
			response: transportResponse.value,
			outcome: classifyTransportOutcome(transportResponse.value),
			method: parsedRequest.method,
			availability: tracker.availability,
		});
	} finally {
		options.availabilityByRequestId.delete(requestId);
	}
}

function bufferTransportResponse(
	response: Response,
	signal: AbortSignal,
): ResultAsync<Response, HostedRequestFailure> {
	return raceWithAbort(response.arrayBuffer(), signal).map((body) =>
		new Response(body, {
			status: response.status,
			statusText: response.statusText,
			headers: response.headers,
		})
	);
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

function classifyTransportOutcome(response: Response): HostedTelemetryOutcome {
	return response.status >= 200 && response.status < 300
		? HostedTelemetryOutcome.Accepted
		: HostedTelemetryOutcome.InvalidRequest;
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
	return jsonRpcProtocolErrorResponse(status, -32000, message, headers);
}

function jsonRpcProtocolErrorResponse(
	status: number,
	code: number,
	message: string,
	headers?: HeadersInit,
): Response {
	return jsonResponse({
		jsonrpc: "2.0",
		error: {
			code,
			message,
		},
		id: null,
	}, { status, headers });
}

export function createHostedInternalErrorResponse(): Response {
	return jsonErrorResponse(500, "Internal server error.");
}

function reportCaughtError(
	error: unknown,
	reportUnexpectedError: (error: Error) => void = console.error,
): void {
	const parsedError = UnexpectedErrorSchema.safeParse(error);
	reportUnexpectedError(parsedError.success ? parsedError.data : new Error(NON_ERROR_REJECTION_MESSAGE));
}
