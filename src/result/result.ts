import type { Result as NeverthrowResult, ResultAsync as NeverthrowResultAsync } from "neverthrow";

/**
 * A failure trace shared by every repository-owned expected failure.
 *
 * The trace preserves one native `Error` by identity across abstraction boundaries, and the context holds static
 * operation labels in the order they were appended. Neither field may carry external input.
 */
export interface ErrorContext {
	readonly trace: Error;
	readonly context: readonly string[];
}

/**
 * The repository result alias for synchronous operations.
 *
 * The failure type is constrained to `ErrorContext` so every expected failure carries an origin trace.
 */
export type Result<T, E extends ErrorContext> = NeverthrowResult<T, E>;

/**
 * The repository result alias for asynchronous operations.
 *
 * The failure type is constrained to `ErrorContext` so every expected failure carries an origin trace.
 */
export type ResultAsync<T, E extends ErrorContext> = NeverthrowResultAsync<T, E>;

/**
 * Initializes a failure context at its semantic origin without mutating the caller's label list.
 */
export function createErrorContext(trace: Error, context: readonly string[] = []): ErrorContext {
	return {
		trace,
		context: [...context],
	};
}
