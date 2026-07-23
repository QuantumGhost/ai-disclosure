import type { ModelContextStatus } from "../context.ts";

export type RateLimitDecision = {
	allowed: boolean;
	retryAfterSeconds?: number;
};

export interface RateLimiter {
	check(identity: string): Promise<RateLimitDecision>;
}

export type HostedTelemetryOutcome =
	| "accepted"
	| "unauthorized"
	| "forbidden_origin"
	| "rate_limited"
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

export type FixedWindowRateLimiterOptions = {
	requests: number;
	windowMs: number;
	now?: () => number;
};

type RateLimitWindow = {
	startedAt: number;
	requestCount: number;
};

export class FixedWindowRateLimiter implements RateLimiter {
	readonly #requests: number;
	readonly #windowMs: number;
	readonly #now: () => number;
	readonly #windows = new Map<string, RateLimitWindow>();

	constructor(options: FixedWindowRateLimiterOptions) {
		this.#requests = options.requests;
		this.#windowMs = options.windowMs;
		this.#now = options.now ?? Date.now;
	}

	check(identity: string): Promise<RateLimitDecision> {
		const now = this.#now();
		const activeWindow = this.#windows.get(identity);

		if (activeWindow === undefined || now >= activeWindow.startedAt + this.#windowMs) {
			this.#windows.set(identity, {
				startedAt: now,
				requestCount: 1,
			});
			return Promise.resolve({ allowed: true });
		}

		if (activeWindow.requestCount >= this.#requests) {
			return Promise.resolve({
				allowed: false,
				retryAfterSeconds: Math.max(
					1,
					Math.ceil(
						(activeWindow.startedAt + this.#windowMs - now) / 1_000,
					),
				),
			});
		}

		activeWindow.requestCount += 1;
		return Promise.resolve({ allowed: true });
	}
}
