import { classifyInboundRequest } from "@modelcontextprotocol/server";
import { err, errAsync, ok, ResultAsync as NeverthrowResultAsync } from "neverthrow";
import { z } from "zod";

import { createErrorContext, type ErrorContext, type Result, type ResultAsync } from "../result/result.ts";
import { HostedTelemetryMethod } from "./_telemetry.ts";

const SUPPORTED_HOSTED_TELEMETRY_METHODS = new Set<HostedTelemetryMethod>([
	HostedTelemetryMethod.Initialize,
	HostedTelemetryMethod.NotificationsInitialized,
	HostedTelemetryMethod.ToolsList,
	HostedTelemetryMethod.ToolsCall,
]);
const SupportedHostedTelemetryMethodSchema = z.nativeEnum(HostedTelemetryMethod).refine((method) =>
	SUPPORTED_HOSTED_TELEMETRY_METHODS.has(method)
);
const TelemetryRequestSchema = z.object({ method: z.string() }).passthrough();
type JsonValue = boolean | number | string | null | JsonValue[] | { [key: string]: JsonValue };
const JsonPrimitiveSchema = z.union([z.boolean(), z.number(), z.string(), z.null()]);
const JsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
	z.union([JsonPrimitiveSchema, z.array(JsonValueSchema), z.record(z.string(), JsonValueSchema)])
);
const JsonBatchSchema = z.array(JsonValueSchema);

export type ParsedMcpRequest = {
	request: Request;
	method: HostedTelemetryMethod;
	isBatch: boolean;
	isModern: boolean;
};

export enum HostedRequestIssue {
	ClientCancelled = "client_cancelled",
	ForbiddenOrigin = "forbidden_origin",
	InvalidContentLength = "invalid_content_length",
	MissingBody = "missing_body",
	RequestBodyTooLarge = "request_body_too_large",
	TimedOut = "timed_out",
}

export type HostedRequestFailure = ErrorContext & {
	issue: HostedRequestIssue;
};

const HOSTED_REQUEST_FAILURE_MESSAGES = {
	[HostedRequestIssue.ClientCancelled]: "The client cancelled the hosted request.",
	[HostedRequestIssue.ForbiddenOrigin]: "The hosted request origin is forbidden.",
	[HostedRequestIssue.InvalidContentLength]: "The hosted request content length is invalid.",
	[HostedRequestIssue.MissingBody]: "The hosted request body is missing.",
	[HostedRequestIssue.RequestBodyTooLarge]: "The hosted request body is too large.",
	[HostedRequestIssue.TimedOut]: "The hosted request timed out.",
} satisfies Record<HostedRequestIssue, string>;

export function validateOrigin(
	originHeader: string | null,
	allowedOrigins: string[],
): Result<string | null, HostedRequestFailure> {
	if (originHeader === null) {
		return ok(null);
	}

	try {
		const normalizedOrigin = new URL(originHeader).origin;
		if (normalizedOrigin !== originHeader || !allowedOrigins.includes(normalizedOrigin)) {
			return err(createHostedRequestFailure(HostedRequestIssue.ForbiddenOrigin));
		}
		return ok(normalizedOrigin);
	} catch (error) {
		if (error instanceof TypeError) {
			return err(createHostedRequestFailure(HostedRequestIssue.ForbiddenOrigin));
		}
		throw error;
	}
}

export function parseContentLength(
	contentLengthHeader: string | null,
): Result<number | null, HostedRequestFailure> {
	if (contentLengthHeader === null) {
		return ok(null);
	}
	if (!/^\d+$/.test(contentLengthHeader)) {
		return err(createHostedRequestFailure(HostedRequestIssue.InvalidContentLength));
	}
	return ok(Number(contentLengthHeader));
}

export function readMcpRequest(
	request: Request,
	maxRequestBytes: number,
): ResultAsync<ParsedMcpRequest, HostedRequestFailure> {
	if (request.signal.aborted) {
		return errAsync(readAbortFailure(request.signal));
	}
	if (request.body === null) {
		return errAsync(createHostedRequestFailure(HostedRequestIssue.MissingBody));
	}

	const reader = request.body.getReader();
	const resultPromise = (async (): Promise<Result<ParsedMcpRequest, HostedRequestFailure>> => {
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
					return err(createHostedRequestFailure(HostedRequestIssue.RequestBodyTooLarge));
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

		return ok({
			request: new Request(request, { body: requestBytes }),
			method: readTelemetryMethod(requestBytes),
			isBatch: isJsonBatch(requestBytes),
			isModern: isModernRequest(request, requestBytes),
		});
	})();

	return raceWithAbort(resultPromise, request.signal).andThen((result) => result);
}

function isJsonBatch(body: Uint8Array): boolean {
	try {
		return JsonBatchSchema.safeParse(JSON.parse(new TextDecoder().decode(body))).success;
	} catch (error) {
		if (error instanceof SyntaxError) {
			return false;
		}
		throw error;
	}
}

function isModernRequest(request: Request, body: Uint8Array): boolean {
	try {
		const parsedBodyResult = JsonValueSchema.safeParse(JSON.parse(new TextDecoder().decode(body)));
		if (!parsedBodyResult.success) {
			return false;
		}
		const protocolVersionHeader = request.headers.get("mcp-protocol-version");
		const mcpMethodHeader = request.headers.get("mcp-method");
		const mcpNameHeader = request.headers.get("mcp-name");
		return classifyInboundRequest({
			httpMethod: request.method,
			body: parsedBodyResult.data,
			...(protocolVersionHeader === null ? {} : { protocolVersionHeader }),
			...(mcpMethodHeader === null ? {} : { mcpMethodHeader }),
			...(mcpNameHeader === null ? {} : { mcpNameHeader }),
		}).kind === "modern";
	} catch (error) {
		if (error instanceof SyntaxError) {
			return false;
		}
		throw error;
	}
}

export function raceWithAbort<T>(
	operation: Promise<T>,
	signal: AbortSignal,
): ResultAsync<T, HostedRequestFailure> {
	const resultPromise = new Promise<Result<T, HostedRequestFailure>>((resolve, reject) => {
		let settled = false;
		const removeAbortListener = () => signal.removeEventListener("abort", onAbort);
		const onAbort = () => {
			if (settled) {
				return;
			}
			settled = true;
			removeAbortListener();
			const failure = readAbortFailure(signal);
			// Give abort-aware operations one turn to finish their cleanup without letting an uncooperative operation
			// prevent the timeout or cancellation response.
			Promise.race([
				operation.then(() => undefined, () => undefined),
				new Promise<void>((resolveCleanupTurn) => setTimeout(resolveCleanupTurn, 0)),
			]).then(() => resolve(err(failure)));
		};

		signal.addEventListener("abort", onAbort, { once: true });
		operation.then(
			(value) => {
				if (settled) {
					return;
				}
				settled = true;
				removeAbortListener();
				resolve(ok(value));
			},
			(error) => {
				if (settled) {
					return;
				}
				settled = true;
				removeAbortListener();
				reject(error);
			},
		);
		if (signal.aborted) {
			onAbort();
		}
	});

	return new NeverthrowResultAsync(resultPromise);
}

export function requestAbortReason(signal: AbortSignal): DOMException {
	if (signal.reason instanceof DOMException) {
		return signal.reason;
	}
	if (signal.reason instanceof Error) {
		return new DOMException(signal.reason.message, "AbortError");
	}
	return new DOMException("Client closed the request.", "AbortError");
}

function readTelemetryMethod(body: Uint8Array): HostedTelemetryMethod {
	try {
		const request = TelemetryRequestSchema.safeParse(JSON.parse(new TextDecoder().decode(body)));
		if (!request.success) {
			return HostedTelemetryMethod.Unknown;
		}
		const method = SupportedHostedTelemetryMethodSchema.safeParse(request.data.method);
		return method.success ? method.data : HostedTelemetryMethod.Unsupported;
	} catch (error) {
		if (error instanceof SyntaxError) {
			return HostedTelemetryMethod.Unknown;
		}
		throw error;
	}
}

export function readAbortFailure(signal: AbortSignal): HostedRequestFailure {
	return createHostedRequestFailure(
		signal.reason instanceof DOMException && signal.reason.name === "TimeoutError"
			? HostedRequestIssue.TimedOut
			: HostedRequestIssue.ClientCancelled,
	);
}

export function createHostedRequestFailure(issue: HostedRequestIssue): HostedRequestFailure {
	return {
		...createErrorContext(new Error(HOSTED_REQUEST_FAILURE_MESSAGES[issue])),
		issue,
	};
}
