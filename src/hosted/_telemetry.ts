import type { ModelContextStatus } from "../model_context/model_context.ts";

export type HostedTelemetryOutcome =
	| "accepted"
	| "unauthorized"
	| "forbidden_origin"
	| "request_too_large"
	| "timed_out"
	| "invalid_request"
	| "method_not_allowed"
	| "not_found"
	| "internal_error";

export type HostedTelemetryEvent = {
	method: string;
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
