import { assert, assertEquals, assertInstanceOf } from "@std/assert";

import { CURRENT_CODING_AGENT_MODEL_TOOL_NAME } from "../mcp/protocol.ts";
import { ModelContextStatus } from "../model_context/model_context.ts";
import { EVALUATION_MCP_SERVER_NAME, parseCodexEventStream } from "./_events.ts";
import { EvaluationFailureReason } from "./_failure.ts";
import type { JsonObject } from "./_json.ts";

Deno.test("parseCodexEventStream records one completed valid target call", () => {
	const result = parseCodexEventStream(jsonLines([
		{ type: "thread.started", thread_id: "thread-1" },
		completedTargetCall("item-1"),
		{ type: "turn.completed", usage: { input_tokens: 10, output_tokens: 5 } },
	]));

	assert(result.isOk());
	assertEquals(result.value, {
		targetCallCount: 1,
		validTargetResultCount: 1,
	});
});

Deno.test("parseCodexEventStream records zero calls while ignoring unrelated valid events", () => {
	const result = parseCodexEventStream(jsonLines([
		{ type: "turn.started" },
		{
			type: "item.completed",
			item: {
				id: "item-1",
				type: "agent_message",
				text: "No current context was requested.",
			},
		},
		{
			type: "item.completed",
			item: {
				id: "item-2",
				type: "mcp_tool_call",
				server: "unrelated_server",
				tool: "unrelated_tool",
				status: "completed",
				result: {},
			},
		},
		{ type: "turn.completed" },
	]));

	assert(result.isOk());
	assertEquals(result.value, {
		targetCallCount: 0,
		validTargetResultCount: 0,
	});
});

Deno.test("parseCodexEventStream preserves duplicate completed target calls", () => {
	const result = parseCodexEventStream(jsonLines([
		completedTargetCall("item-1"),
		completedTargetCall("item-2"),
		{ type: "turn.completed" },
	]));

	assert(result.isOk());
	assertEquals(result.value, {
		targetCallCount: 2,
		validTargetResultCount: 2,
	});
});

Deno.test("parseCodexEventStream reports malformed JSON and malformed target events", () => {
	const malformedJson = parseCodexEventStream('{"type":"turn.started"}\nnot-json');
	assertEvaluationFailure(malformedJson, {
		evaluationFailure: EvaluationFailureReason.InvalidCodexEvent,
		lineNumber: 2,
	});

	const malformedTarget = parseCodexEventStream(jsonLines([
		{
			type: "item.completed",
			item: {
				type: "mcp_tool_call",
				server: EVALUATION_MCP_SERVER_NAME,
				tool: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
				status: "completed",
				result: { structured_content: { status: "invented" } },
			},
		},
		{ type: "turn.completed" },
	]));
	assertEvaluationFailure(malformedTarget, {
		evaluationFailure: EvaluationFailureReason.InvalidTargetEvent,
		lineNumber: 1,
	});
});

Deno.test("parseCodexEventStream distinguishes failed target calls and missing terminal events", () => {
	const failedTarget = parseCodexEventStream(jsonLines([
		{
			type: "item.completed",
			item: {
				type: "mcp_tool_call",
				server: EVALUATION_MCP_SERVER_NAME,
				tool: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
				status: "failed",
				error: { message: "sensitive upstream detail" },
			},
		},
		{ type: "turn.completed" },
	]));
	assertEvaluationFailure(failedTarget, {
		evaluationFailure: EvaluationFailureReason.TargetCallFailed,
		lineNumber: 1,
	});

	const missingTerminal = parseCodexEventStream(jsonLines([
		{ type: "turn.started" },
		completedTargetCall("item-1"),
	]));
	assertEvaluationFailure(missingTerminal, {
		evaluationFailure: EvaluationFailureReason.MissingTerminalEvent,
	});
});

function completedTargetCall(id: string): JsonObject {
	return {
		type: "item.completed",
		item: {
			id,
			type: "mcp_tool_call",
			server: EVALUATION_MCP_SERVER_NAME,
			tool: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
			status: "completed",
			result: {
				structured_content: {
					status: ModelContextStatus.Known,
					model: "gpt-5.6-sol",
					reasoningLevel: "high",
					source: "request:x-codex-turn-metadata",
				},
			},
		},
	};
}

function jsonLines(events: readonly JsonObject[]): string {
	return events.map((event) => JSON.stringify(event)).join("\n");
}

function assertEvaluationFailure(
	result: ReturnType<typeof parseCodexEventStream>,
	expected: Record<string, string | number>,
): void {
	assert(result.isErr());
	const { trace, context, ...recovery } = result.error;
	assertEquals(recovery, expected);
	assertInstanceOf(trace, Error);
	assertEquals(context, []);
	assertEquals(trace.message.includes("sensitive upstream detail"), false);
}
