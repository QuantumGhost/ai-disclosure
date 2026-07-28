import { assertEquals, assertFalse, assertStrictEquals } from "@std/assert";
import { err, errAsync } from "neverthrow";

import {
	appendErrorContext,
	createErrorContext,
	type ErrorContext,
	type Result,
	type ResultAsync,
} from "./result.ts";

enum ExampleFailureIssue {
	Rejected = "rejected",
}

type ExampleFailure = ErrorContext & {
	issue: ExampleFailureIssue.Rejected;
};

Deno.test("createErrorContext preserves the trace and copies initial context", () => {
	const trace = new Error("failure origin");
	const initialContext = ["parse_input"];

	const errorContext = createErrorContext(trace, initialContext);
	initialContext.push("mutated_after_creation");

	assertStrictEquals(errorContext.trace, trace);
	assertEquals(errorContext.context, ["parse_input"]);
});

Deno.test("appendErrorContext preserves trace identity and appends without mutation", () => {
	const trace = new Error("failure origin");
	const source = {
		...createErrorContext(trace, ["parse_input"]),
		issue: ExampleFailureIssue.Rejected,
		lowerLayerDetail: "must_not_leak",
	};

	const errorContext = appendErrorContext(source, "create_request");

	assertStrictEquals(errorContext.trace, trace);
	assertEquals(errorContext.context, ["parse_input", "create_request"]);
	assertEquals(source.context, ["parse_input"]);
	assertFalse("issue" in errorContext);
	assertFalse("lowerLayerDetail" in errorContext);
});

Deno.test("repository result aliases accept failures with ErrorContext", async () => {
	const trace = new Error("failure origin");
	const failure: ExampleFailure = {
		...createErrorContext(trace),
		issue: ExampleFailureIssue.Rejected,
	};
	const result: Result<string, ExampleFailure> = err(failure);
	const asyncResult: ResultAsync<string, ExampleFailure> = errAsync(failure);

	assertEquals(result.isErr(), true);
	assertEquals((await asyncResult).isErr(), true);
});
