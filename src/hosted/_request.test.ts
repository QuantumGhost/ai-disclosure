import { assert, assertEquals, assertInstanceOf, assertRejects } from "@std/assert";
import { ok } from "neverthrow";

import type { Result } from "../result/result.ts";
import { HostedTelemetryMethod } from "./_telemetry.ts";
import {
	type HostedRequestFailure,
	HostedRequestIssue,
	parseContentLength,
	raceWithAbort,
	readMcpRequest,
	validateOrigin,
} from "./_request.ts";

const VALID_MCP_REQUEST = {
	jsonrpc: "2.0",
	id: 1,
	method: "tools/list",
	params: {},
} as const;

Deno.test("request origin parsing returns normalized allowed origins and typed rejection", () => {
	assertEquals(validateOrigin(null, []), ok(null));
	assertEquals(
		validateOrigin("https://allowed.example", ["https://allowed.example"]),
		ok("https://allowed.example"),
	);
	for (const origin of ["not-an-origin", "https://forbidden.example", "https://allowed.example/path"]) {
		assertRequestFailure(
			validateOrigin(origin, ["https://allowed.example"]),
			HostedRequestIssue.ForbiddenOrigin,
		);
	}
});

Deno.test("content-length parsing returns typed invalid header failures", () => {
	assertEquals(parseContentLength(null), ok(null));
	assertEquals(parseContentLength("1024"), ok(1024));
	for (const contentLength of ["", "-1", "1.5", "invalid"]) {
		assertRequestFailure(
			parseContentLength(contentLength),
			HostedRequestIssue.InvalidContentLength,
		);
	}
});

Deno.test("request reading returns the parsed MCP request and releases the stream lock", async () => {
	const request = createRequest(JSON.stringify(VALID_MCP_REQUEST));

	assertEquals(
		await readMcpRequest(request, 4_096),
		ok({
			body: VALID_MCP_REQUEST,
			method: HostedTelemetryMethod.ToolsList,
		}),
	);
	assertEquals(request.body?.locked, false);
});

Deno.test("request reading returns typed body and syntax failures", async () => {
	assertRequestFailure(
		await readMcpRequest(new Request("https://mcp.example/mcp", { method: "POST" }), 4_096),
		HostedRequestIssue.MissingBody,
	);
	assertRequestFailure(
		await readMcpRequest(createRequest("x".repeat(1_025)), 1_024),
		HostedRequestIssue.RequestBodyTooLarge,
	);
	assertRequestFailure(
		await readMcpRequest(createRequest("{malformed-json"), 4_096),
		HostedRequestIssue.InvalidJson,
	);
	assertRequestFailure(
		await readMcpRequest(createRequest("{}"), 4_096),
		HostedRequestIssue.InvalidMcpRequest,
	);
});

Deno.test("request reading preserves unknown stream failures and releases the lock", async () => {
	const request = new Request("https://mcp.example/mcp", {
		method: "POST",
		body: new ReadableStream<Uint8Array>({
			start(controller): void {
				controller.error(new Error("unknown stream failure"));
			},
		}),
	});

	await assertRejects(
		async () => {
			await readMcpRequest(request, 4_096);
		},
		Error,
		"unknown stream failure",
	);
	assertEquals(request.body?.locked, false);
});

Deno.test("request operation race returns typed timeout and client cancellation", async () => {
	const timeoutController = new AbortController();
	timeoutController.abort(new DOMException("timed out", "TimeoutError"));
	assertRequestFailure(
		await raceWithAbort(new Promise<string>(() => {}), timeoutController.signal),
		HostedRequestIssue.TimedOut,
	);

	const clientController = new AbortController();
	clientController.abort(new DOMException("client closed", "AbortError"));
	assertRequestFailure(
		await raceWithAbort(new Promise<string>(() => {}), clientController.signal),
		HostedRequestIssue.ClientCancelled,
	);
	assertEquals(
		await raceWithAbort(Promise.resolve("accepted"), new AbortController().signal),
		ok("accepted"),
	);
});

Deno.test("request operation race preserves unknown operation rejection", async () => {
	await assertRejects(
		async () => {
			await raceWithAbort(
				Promise.reject(new Error("unknown operation failure")),
				new AbortController().signal,
			);
		},
		Error,
		"unknown operation failure",
	);
});

function createRequest(body: string): Request {
	return new Request("https://mcp.example/mcp", {
		method: "POST",
		body,
	});
}

function assertRequestFailure<T>(
	requestResult: Result<T, HostedRequestFailure>,
	issue: HostedRequestIssue,
): void {
	assert(requestResult.isErr());
	assertEquals(requestResult.error.issue, issue);
	assertInstanceOf(requestResult.error.trace, Error);
	assert(typeof requestResult.error.trace.stack === "string");
	assertEquals(requestResult.error.context, []);
}
