import { describe, expect, it, vi } from "vitest";

import { ModelContextState, UnavailableReason, UnknownReasoningReason } from "../../core/model_context.ts";
import {
	CodexHookEvent,
	type CodexHookInput,
	CodexHookPayloadSchema,
	CodexInputIssue,
	CodexSessionSource,
	parseCodexHookStdin,
} from "./_input.ts";

interface CodexStdinPayload {
	readonly session_id: string;
	readonly hook_event_name: CodexHookEvent;
	readonly model?: string;
	readonly source?: CodexSessionSource;
	readonly transcript_path?: string;
}

function stdinFor(payload: CodexStdinPayload): string {
	return JSON.stringify(payload);
}

function expectInput(result: ReturnType<typeof parseCodexHookStdin>): CodexHookInput {
	if (result.isErr()) {
		throw new Error(`fixture payload must parse: ${result.error.context.join(",")}`);
	}
	return result.value;
}

describe("parseCodexHookStdin", () => {
	it("parses a SessionStart payload with its event name and model", () => {
		const input = expectInput(
			parseCodexHookStdin(
				stdinFor({
					session_id: "session-1",
					hook_event_name: CodexHookEvent.SessionStart,
					model: "gpt-5.1-codex",
					source: CodexSessionSource.Startup,
				}),
			),
		);

		expect(input.event).toBe(CodexHookEvent.SessionStart);
		expect(input.modelContext).toEqual({
			state: ModelContextState.UnknownReasoning,
			model: "gpt-5.1-codex",
			reasoningLevel: null,
			reason: UnknownReasoningReason.NotReported,
		});
	});

	it("parses a UserPromptSubmit payload", () => {
		const input = expectInput(
			parseCodexHookStdin(
				stdinFor({
					session_id: "session-1",
					hook_event_name: CodexHookEvent.UserPromptSubmit,
					model: "gpt-5.1-codex",
				}),
			),
		);

		expect(input.event).toBe(CodexHookEvent.UserPromptSubmit);
	});

	it("treats a missing model as unavailable", () => {
		const input = expectInput(
			parseCodexHookStdin(stdinFor({ session_id: "session-1", hook_event_name: CodexHookEvent.UserPromptSubmit })),
		);

		expect(input.modelContext).toEqual({
			state: ModelContextState.Unavailable,
			model: null,
			reasoningLevel: null,
			reason: UnavailableReason.Missing,
		});
	});

	it("treats the routing policy value auto as unavailable", () => {
		const input = expectInput(
			parseCodexHookStdin(
				stdinFor({
					session_id: "session-1",
					hook_event_name: CodexHookEvent.UserPromptSubmit,
					model: "AUTO",
				}),
			),
		);

		expect(input.modelContext.state).toBe(ModelContextState.Unavailable);
		expect(input.modelContext.state === ModelContextState.Unavailable ? input.modelContext.reason : null).toBe(
			UnavailableReason.Auto,
		);
	});

	it("keeps a model value with an effort suffix verbatim", () => {
		const input = expectInput(
			parseCodexHookStdin(
				stdinFor({
					session_id: "session-1",
					hook_event_name: CodexHookEvent.UserPromptSubmit,
					model: "gpt-5.1-codex-max (xhigh)",
				}),
			),
		);

		expect(input.modelContext.model).toBe("gpt-5.1-codex-max (xhigh)");
	});

	it.each([
		[CodexSessionSource.Startup, true],
		[CodexSessionSource.Clear, true],
		[CodexSessionSource.Compact, true],
		[CodexSessionSource.Resume, false],
		[CodexSessionSource.Fork, false],
	] as const)("treats the session source %s as freshSession=%s", (source, freshSession) => {
		const input = expectInput(
			parseCodexHookStdin(
				stdinFor({
					session_id: "session-1",
					hook_event_name: CodexHookEvent.SessionStart,
					model: "gpt-5",
					source,
				}),
			),
		);

		expect(input.freshSession).toBe(freshSession);
	});

	it("does not treat a SessionStart without a source as fresh", () => {
		const input = expectInput(
			parseCodexHookStdin(
				stdinFor({ session_id: "session-1", hook_event_name: CodexHookEvent.SessionStart, model: "gpt-5" }),
			),
		);

		expect(input.freshSession).toBe(false);
	});

	it("never treats a UserPromptSubmit as fresh", () => {
		const input = expectInput(
			parseCodexHookStdin(
				stdinFor({
					session_id: "session-1",
					hook_event_name: CodexHookEvent.UserPromptSubmit,
					model: "gpt-5",
				}),
			),
		);

		expect(input.freshSession).toBe(false);
	});

	it("discards unrelated fields, including the transcript path", () => {
		const input = expectInput(
			parseCodexHookStdin(
				stdinFor({
					session_id: "session-1",
					hook_event_name: CodexHookEvent.SessionStart,
					model: "gpt-5",
					transcript_path: "/tmp/transcript.jsonl",
				}),
			),
		);

		expect(Object.keys(input).sort()).toEqual(["event", "freshSession", "modelContext", "sessionId"]);
	});

	it("carries a rejected session identifier instead of failing the parse", () => {
		const input = expectInput(
			parseCodexHookStdin(
				stdinFor({
					session_id: "../escape",
					hook_event_name: CodexHookEvent.UserPromptSubmit,
					model: "gpt-5",
				}),
			),
		);

		expect(input.sessionId.isErr()).toBe(true);
		expect(input.modelContext.model).toBe("gpt-5");
	});

	it("carries the validated session identifier", () => {
		const input = expectInput(
			parseCodexHookStdin(
				stdinFor({
					session_id: "550e8400-e29b-41d4-a716-446655440000",
					hook_event_name: CodexHookEvent.UserPromptSubmit,
					model: "gpt-5",
				}),
			),
		);

		expect(input.sessionId.isOk() ? input.sessionId.value.value : null).toBe("550e8400-e29b-41d4-a716-446655440000");
	});

	it("treats an explicit null model as unavailable instead of rejecting the payload", () => {
		const input = expectInput(
			parseCodexHookStdin(
				JSON.stringify({
					session_id: "session-1",
					hook_event_name: CodexHookEvent.UserPromptSubmit,
					model: null,
				}),
			),
		);

		expect(input.modelContext).toEqual({
			state: ModelContextState.Unavailable,
			model: null,
			reasoningLevel: null,
			reason: UnavailableReason.Missing,
		});
	});

	it("treats a null session source and transcript path as absent", () => {
		const input = expectInput(
			parseCodexHookStdin(
				JSON.stringify({
					session_id: "session-1",
					hook_event_name: CodexHookEvent.SessionStart,
					model: "gpt-5",
					source: null,
					transcript_path: null,
				}),
			),
		);

		expect(input.freshSession).toBe(false);
		expect(input.modelContext.model).toBe("gpt-5");
	});

	it("rethrows a decoding exception that is not a JSON syntax error", () => {
		const spy = vi.spyOn(JSON, "parse").mockImplementation(() => {
			throw new TypeError("unexpected parse defect");
		});
		try {
			expect(() => parseCodexHookStdin("{}")).toThrow("unexpected parse defect");
		} finally {
			spy.mockRestore();
		}
	});

	it("returns the malformed-payload failure for undecodable JSON", () => {
		const result = parseCodexHookStdin("{not json");

		expect(result.isErr() ? result.error.codexInputIssue : null).toBe(CodexInputIssue.MalformedPayload);
		expect(result.isErr() ? result.error.context : []).toEqual(["decode_codex_stdin"]);
	});

	it.each(["42", "null", '"text"', "[]", "true"])("returns the malformed-payload failure for %s", (stdin) => {
		const result = parseCodexHookStdin(stdin);

		expect(result.isErr() ? result.error.codexInputIssue : null).toBe(CodexInputIssue.MalformedPayload);
	});

	it("returns the malformed-payload failure for an unregistered event", () => {
		const result = parseCodexHookStdin(
			JSON.stringify({ session_id: "session-1", hook_event_name: "PreToolUse", model: "gpt-5" }),
		);

		expect(result.isErr()).toBe(true);
	});

	it("returns the malformed-payload failure for a missing session identifier", () => {
		const result = parseCodexHookStdin(JSON.stringify({ hook_event_name: CodexHookEvent.UserPromptSubmit }));

		expect(result.isErr()).toBe(true);
	});

	it("uses the validation context label for a payload that decodes but fails the schema", () => {
		const result = parseCodexHookStdin(JSON.stringify({ hook_event_name: CodexHookEvent.UserPromptSubmit }));

		expect(result.isErr() ? result.error.context : []).toEqual(["validate_codex_payload"]);
	});

	it("reports a static origin trace", () => {
		const result = parseCodexHookStdin("{not json");

		expect(result.isErr() ? result.error.trace.message : null).toBe("codex hook payload failed validation");
	});
});

describe("CodexHookPayloadSchema", () => {
	it("rejects a SessionStart with an unknown source value", () => {
		const parsed = CodexHookPayloadSchema.safeParse({
			session_id: "session-1",
			hook_event_name: CodexHookEvent.SessionStart,
			source: "restart",
		});

		expect(parsed.success).toBe(false);
	});

	it("rejects a payload whose event name is missing", () => {
		expect(CodexHookPayloadSchema.safeParse({ session_id: "session-1" }).success).toBe(false);
	});
});

describe("CodexHookEvent and CodexSessionSource", () => {
	it("declares exactly the two registered events", () => {
		expect(Object.values(CodexHookEvent)).toEqual(["SessionStart", "UserPromptSubmit"]);
	});

	it("declares the five session sources", () => {
		expect(Object.values(CodexSessionSource)).toEqual(["startup", "resume", "clear", "compact", "fork"]);
	});
});
