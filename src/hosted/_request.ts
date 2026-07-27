import { type JSONRPCMessage, JSONRPCMessageSchema } from "@modelcontextprotocol/sdk/types.js";
import { err, errAsync, ok, type Result, ResultAsync } from "neverthrow";
import { z } from "zod";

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
const McpRequestBodySchema = JSONRPCMessageSchema.or(JSONRPCMessageSchema.array());

type McpRequestBody = JSONRPCMessage | JSONRPCMessage[];

export type ParsedMcpRequest = {
	body: McpRequestBody;
	method: HostedTelemetryMethod;
};

export enum HostedRequestFailureKind {
	ClientCancelled = "client_cancelled",
	ForbiddenOrigin = "forbidden_origin",
	InvalidContentLength = "invalid_content_length",
	InvalidJson = "invalid_json",
	InvalidMcpRequest = "invalid_mcp_request",
	MissingBody = "missing_body",
	RequestBodyTooLarge = "request_body_too_large",
	TimedOut = "timed_out",
}

export type HostedRequestFailure =
	| { kind: HostedRequestFailureKind.ClientCancelled }
	| { kind: HostedRequestFailureKind.ForbiddenOrigin }
	| { kind: HostedRequestFailureKind.InvalidContentLength }
	| { kind: HostedRequestFailureKind.InvalidJson }
	| { kind: HostedRequestFailureKind.InvalidMcpRequest }
	| { kind: HostedRequestFailureKind.MissingBody }
	| { kind: HostedRequestFailureKind.RequestBodyTooLarge }
	| { kind: HostedRequestFailureKind.TimedOut };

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
			return err({ kind: HostedRequestFailureKind.ForbiddenOrigin });
		}
		return ok(normalizedOrigin);
	} catch (error) {
		if (error instanceof TypeError) {
			return err({ kind: HostedRequestFailureKind.ForbiddenOrigin });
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
		return err({ kind: HostedRequestFailureKind.InvalidContentLength });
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
		return errAsync({ kind: HostedRequestFailureKind.MissingBody });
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
					return err({ kind: HostedRequestFailureKind.RequestBodyTooLarge });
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

		try {
			const parsedBody = McpRequestBodySchema.safeParse(JSON.parse(new TextDecoder().decode(requestBytes)));
			if (!parsedBody.success) {
				return err({ kind: HostedRequestFailureKind.InvalidMcpRequest });
			}
			return ok({
				body: parsedBody.data,
				method: readTelemetryMethod(parsedBody.data),
			});
		} catch (error) {
			if (error instanceof SyntaxError) {
				return err({ kind: HostedRequestFailureKind.InvalidJson });
			}
			throw error;
		}
	})();

	return raceWithAbort(resultPromise, request.signal).andThen((result) => result);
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

	return new ResultAsync(resultPromise);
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

function readTelemetryMethod(body: McpRequestBody): HostedTelemetryMethod {
	if (Array.isArray(body) || !("method" in body)) {
		return HostedTelemetryMethod.Unknown;
	}

	const method = SupportedHostedTelemetryMethodSchema.safeParse(body.method);
	return method.success ? method.data : HostedTelemetryMethod.Unsupported;
}

export function readAbortFailure(signal: AbortSignal): HostedRequestFailure {
	return signal.reason instanceof DOMException && signal.reason.name === "TimeoutError"
		? { kind: HostedRequestFailureKind.TimedOut }
		: { kind: HostedRequestFailureKind.ClientCancelled };
}
