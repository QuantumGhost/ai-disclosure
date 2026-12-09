import { err, ResultAsync as NeverthrowResultAsync, ok } from "neverthrow";
import { describe, expect, it } from "vitest";

import { createErrorContext, type ErrorContext, type Result, type ResultAsync } from "./result.ts";

interface TestFailure extends ErrorContext {
	readonly failureKind: "test_failure";
}

function createTestFailure(): TestFailure {
	return { ...createErrorContext(new Error("test failure")), failureKind: "test_failure" };
}

describe("createErrorContext", () => {
	it("preserves the origin trace by identity", () => {
		const trace = new Error("origin");

		const context = createErrorContext(trace);

		expect(context.trace).toBe(trace);
	});

	it("defaults to an empty ordered context", () => {
		const context = createErrorContext(new Error("origin"));

		expect(context.context).toEqual([]);
	});

	it("copies the supplied labels instead of aliasing the caller's array", () => {
		const labels = ["first"];
		const context = createErrorContext(new Error("origin"), labels);

		expect(context.context).toEqual(["first"]);
		expect(context.context).not.toBe(labels);
	});

	it("carries only the trace and the context labels", () => {
		const context = createErrorContext(new Error("origin"), ["first", "second"]);

		expect(Object.keys(context).sort()).toEqual(["context", "trace"]);
	});

	it("keeps the static label text exactly as supplied", () => {
		const context = createErrorContext(new Error("origin"), ["parse_model_context"]);

		expect(context.context[0]).toBe("parse_model_context");
	});

	it("does not mutate the source label list", () => {
		const labels = Object.freeze(["first"]);
		const context = createErrorContext(new Error("origin"), labels);

		expect(labels).toEqual(["first"]);
		expect(context.context).toEqual(["first"]);
	});
});

describe("Result aliases", () => {
	it("carries a successful value through neverthrow", () => {
		const result: Result<number, TestFailure> = ok(42);

		expect(result.isOk()).toBe(true);
		expect(result.isOk() ? result.value : null).toBe(42);
	});

	it("carries an expected failure that extends the error context", () => {
		const failure = createTestFailure();
		const result: Result<number, TestFailure> = err(failure);

		expect(result.isErr()).toBe(true);
		expect(result.isErr() ? result.error : null).toBe(failure);
	});

	it("resolves an asynchronous success", async () => {
		const result: ResultAsync<number, TestFailure> = new NeverthrowResultAsync(Promise.resolve(ok(1)));

		const settled = await result;

		expect(settled.isOk()).toBe(true);
	});

	it("resolves an asynchronous expected failure with the same trace", async () => {
		const failure = createTestFailure();
		const result: ResultAsync<number, TestFailure> = new NeverthrowResultAsync(Promise.resolve(err(failure)));

		const settled = await result;

		expect(settled.isErr()).toBe(true);
		expect(settled.isErr() ? settled.error.trace : null).toBe(failure.trace);
	});
});
