import { assert, assertEquals, assertInstanceOf, assertRejects } from "@std/assert";
import { ok } from "neverthrow";
import { z } from "zod";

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
const ValidMcpRequestSchema = z.object({
	jsonrpc: z.literal("2.0"),
	id: z.literal(1),
	method: z.literal("tools/list"),
	params: z.object({}),
});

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
	const result = await readMcpRequest(request, 4_096);
	assert(result.isOk());
	assertEquals(result.value.method, HostedTelemetryMethod.ToolsList);
	assertEquals(result.value.isBatch, false);
	assertEquals(result.value.isModern, false);
	assertEquals(ValidMcpRequestSchema.parse(await result.value.request.json()), VALID_MCP_REQUEST);
	assertEquals(request.body?.locked, false);
});

Deno.test("request reading identifies SDK-classified modern requests", async () => {
	const modernRequest = {
		jsonrpc: "2.0",
		id: 1,
		method: "tools/list",
		params: {
			_meta: {
				"io.modelcontextprotocol/protocolVersion": "2026-07-28",
				"io.modelcontextprotocol/clientInfo": {
					name: "request-test-client",
					version: "0.1.0",
				},
				"io.modelcontextprotocol/clientCapabilities": {},
			},
		},
	};
	const result = await readMcpRequest(createRequest(JSON.stringify(modernRequest)), 4_096);

	assert(result.isOk());
	assertEquals(result.value.isModern, true);
});

Deno.test("request reading identifies only top-level JSON arrays as batches", async () => {
	const batch = await readMcpRequest(createRequest(JSON.stringify([VALID_MCP_REQUEST])), 4_096);
	assert(batch.isOk());
	assertEquals(batch.value.isBatch, true);
	assertEquals(batch.value.method, HostedTelemetryMethod.Unknown);

	const object = await readMcpRequest(createRequest(JSON.stringify({ values: [] })), 4_096);
	assert(object.isOk());
	assertEquals(object.value.isBatch, false);
});

Deno.test("request reading returns typed body and size failures", async () => {
	assertRequestFailure(
		await readMcpRequest(new Request("https://mcp.example/mcp", { method: "POST" }), 4_096),
		HostedRequestIssue.MissingBody,
	);
	assertRequestFailure(
		await readMcpRequest(createRequest("x".repeat(1_025)), 1_024),
		HostedRequestIssue.RequestBodyTooLarge,
	);
	for (const body of ["{malformed-json", "{}", "1e400"] as const) {
		const result = await readMcpRequest(createRequest(body), 4_096);
		assert(result.isOk());
		assertEquals(result.value.method, HostedTelemetryMethod.Unknown);
		assertEquals(result.value.isBatch, false);
		assertEquals(await result.value.request.text(), body);
	}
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
