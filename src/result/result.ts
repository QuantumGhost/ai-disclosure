import type { Result as NeverthrowResult, ResultAsync as NeverthrowResultAsync } from "neverthrow";

export interface ErrorContext {
	readonly trace: Error;
	readonly context: readonly string[];
}

export type Result<T, E extends ErrorContext> = NeverthrowResult<T, E>;

export type ResultAsync<T, E extends ErrorContext> = NeverthrowResultAsync<T, E>;

export function createErrorContext(
	trace: Error,
	context: readonly string[] = [],
): ErrorContext {
	return {
		trace,
		context: [...context],
	};
}

export function appendErrorContext(
	source: ErrorContext,
	context: string,
): ErrorContext {
	return {
		trace: source.trace,
		context: [...source.context, context],
	};
}
