import type { ModelContextStatus } from "../model_context/model_context.ts";

export enum HostedTelemetryOutcome {
	Accepted = "accepted",
	Unauthorized = "unauthorized",
	ForbiddenOrigin = "forbidden_origin",
	RequestTooLarge = "request_too_large",
	TimedOut = "timed_out",
	InvalidRequest = "invalid_request",
	MethodNotAllowed = "method_not_allowed",
	NotFound = "not_found",
	InternalError = "internal_error",
}

export enum HostedTelemetryMethod {
	Initialize = "initialize",
	NotificationsInitialized = "notifications/initialized",
	ToolsList = "tools/list",
	ToolsCall = "tools/call",
	Unknown = "unknown",
	Unsupported = "unsupported",
}

export type HostedTelemetryEvent = {
	method: HostedTelemetryMethod;
	outcome: HostedTelemetryOutcome;
	latencyMs: number;
	availability?: ModelContextStatus;
};

export interface TelemetrySink {
	record(event: HostedTelemetryEvent): void | Promise<void>;
}

export function createJsonTelemetrySink(
	write: (line: string) => void = console.info,
): TelemetrySink {
	return {
		record(event: HostedTelemetryEvent): void {
			write(JSON.stringify(event));
		},
	};
}
