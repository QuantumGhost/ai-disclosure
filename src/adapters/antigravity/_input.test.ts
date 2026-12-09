import { describe, expect, it, vi } from "vitest";

import { ModelContextState, UnavailableReason, UnknownReasoningReason } from "../../core/model_context.ts";
import {
	AntigravityHookEvent,
	type AntigravityHookInput,
	AntigravityHookPayloadSchema,
	AntigravityInputIssue,
	isFirstInvocationOfTurn,
	parseAntigravityHookStdin,
} from "./_input.ts";

interface AntigravityStdinPayload {
	readonly conversationId: string;
	readonly hookEventName: AntigravityHookEvent;
	readonly modelName?: string;
	readonly isBattleMode?: boolean;
	readonly invocationNum?: number;
	readonly artifactDirectoryPath?: string;
}

function stdinFor(payload: AntigravityStdinPayload): string {
	return JSON.stringify(payload);
}

function expectInput(result: ReturnType<typeof parseAntigravityHookStdin>): AntigravityHookInput {
	if (result.isErr()) {
		throw new Error(`fixture payload must parse: ${result.error.context.join(",")}`);
	}
	return result.value;
}

describe("parseAntigravityHookStdin", () => {
	it("parses a SessionStart payload with neither source nor invocationNum", () => {
		const input = expectInput(
			parseAntigravityHookStdin(
				stdinFor({
					conversationId: "conversation-1",
					hookEventName: AntigravityHookEvent.SessionStart,
					modelName: "Gemini 3 Pro (high)",
				}),
			),
		);

		expect(input.event).toBe(AntigravityHookEvent.SessionStart);
		expect(input.invocationNum).toBe(0);
		expect(input.freshSession).toBe(true);
		expect(input.modelContext.model).toBe("Gemini 3 Pro (high)");
	});

	it("keeps the model name verbatim including an effort suffix", () => {
		const input = expectInput(
			parseAntigravityHookStdin(
				stdinFor({
					conversationId: "conversation-1",
					hookEventName: AntigravityHookEvent.PreInvocation,
					modelName: "Claude Sonnet 4.5 (thinking)",
					invocationNum: 0,
				}),
			),
		);

		expect(input.modelContext.model).toBe("Claude Sonnet 4.5 (thinking)");
	});

	it("defaults an omitted invocationNum to zero", () => {
		const input = expectInput(
			parseAntigravityHookStdin(
				stdinFor({
					conversationId: "conversation-1",
					hookEventName: AntigravityHookEvent.PreInvocation,
					modelName: "Gemini 3 Pro",
				}),
			),
		);

		expect(input.invocationNum).toBe(0);
		expect(input.freshSession).toBe(false);
		expect(isFirstInvocationOfTurn(input)).toBe(true);
	});

	it("defaults an omitted isBattleMode to false", () => {
		const input = expectInput(
			parseAntigravityHookStdin(
				stdinFor({
					conversationId: "conversation-1",
					hookEventName: AntigravityHookEvent.PreInvocation,
					modelName: "Gemini 3 Pro",
					invocationNum: 0,
				}),
			),
		);

		expect(input.modelContext.state).toBe(ModelContextState.UnknownReasoning);
	});

	it("keeps a positive invocation number and reports it as not the first invocation", () => {
		const input = expectInput(
			parseAntigravityHookStdin(
				stdinFor({
					conversationId: "conversation-1",
					hookEventName: AntigravityHookEvent.PreInvocation,
					modelName: "Gemini 3 Pro",
					invocationNum: 2,
				}),
			),
		);

		expect(input.invocationNum).toBe(2);
		expect(isFirstInvocationOfTurn(input)).toBe(false);
	});

	it("treats a battle-mode invocation as unavailable regardless of the model", () => {
		const input = expectInput(
			parseAntigravityHookStdin(
				stdinFor({
					conversationId: "conversation-1",
					hookEventName: AntigravityHookEvent.PreInvocation,
					modelName: "Gemini 3 Pro",
					isBattleMode: true,
					invocationNum: 0,
				}),
			),
		);

		expect(input.modelContext).toEqual({
			state: ModelContextState.Unavailable,
			model: null,
			reasoningLevel: null,
			reason: UnavailableReason.BattleMode,
		});
	});

	it("ignores a battle-mode flag on SessionStart", () => {
		const input = expectInput(
			parseAntigravityHookStdin(
				stdinFor({
					conversationId: "conversation-1",
					hookEventName: AntigravityHookEvent.SessionStart,
					modelName: "Gemini 3 Pro",
					isBattleMode: true,
				}),
			),
		);

		expect(input.modelContext.state).toBe(ModelContextState.UnknownReasoning);
	});

	it("treats the routing policy value auto as unavailable", () => {
		const input = expectInput(
			parseAntigravityHookStdin(
				stdinFor({
					conversationId: "conversation-1",
					hookEventName: AntigravityHookEvent.PreInvocation,
					modelName: "auto",
					invocationNum: 0,
				}),
			),
		);

		expect(input.modelContext.state).toBe(ModelContextState.Unavailable);
		expect(input.modelContext.state === ModelContextState.Unavailable ? input.modelContext.reason : null).toBe(
			UnavailableReason.Auto,
		);
	});

	it("treats a missing model name as unavailable", () => {
		const input = expectInput(
			parseAntigravityHookStdin(
				stdinFor({
					conversationId: "conversation-1",
					hookEventName: AntigravityHookEvent.PreInvocation,
					invocationNum: 0,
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

	it("produces unknown_reasoning for a usable model because Antigravity reports no reasoning level", () => {
		const input = expectInput(
			parseAntigravityHookStdin(
				stdinFor({
					conversationId: "conversation-1",
					hookEventName: AntigravityHookEvent.PreInvocation,
					modelName: "Gemini 3 Pro",
					invocationNum: 0,
				}),
			),
		);

		expect(input.modelContext).toEqual({
			state: ModelContextState.UnknownReasoning,
			model: "Gemini 3 Pro",
			reasoningLevel: null,
			reason: UnknownReasoningReason.NotReported,
		});
	});

	it("retains the artifact directory path", () => {
		const input = expectInput(
			parseAntigravityHookStdin(
				stdinFor({
					conversationId: "conversation-1",
					hookEventName: AntigravityHookEvent.SessionStart,
					modelName: "Gemini 3 Pro",
					artifactDirectoryPath: "/tmp/artifact",
				}),
			),
		);

		expect(input.artifactDirectoryPath).toBe("/tmp/artifact");
	});

	it("leaves the artifact directory path undefined when it is omitted", () => {
		const input = expectInput(
			parseAntigravityHookStdin(
				stdinFor({
					conversationId: "conversation-1",
					hookEventName: AntigravityHookEvent.SessionStart,
					modelName: "Gemini 3 Pro",
				}),
			),
		);

		expect(input.artifactDirectoryPath).toBeUndefined();
	});

	it("discards unrelated fields", () => {
		const input = expectInput(
			parseAntigravityHookStdin(
				JSON.stringify({
					conversationId: "conversation-1",
					hookEventName: AntigravityHookEvent.SessionStart,
					modelName: "Gemini 3 Pro",
					unrelated: { nested: true },
				}),
			),
		);

		expect(Object.keys(input).sort()).toEqual([
			"artifactDirectoryPath",
			"event",
			"freshSession",
			"invocationNum",
			"modelContext",
			"sessionId",
		]);
	});

	it("carries a rejected conversation identifier instead of failing the parse", () => {
		const input = expectInput(
			parseAntigravityHookStdin(
				stdinFor({
					conversationId: "../../escape",
					hookEventName: AntigravityHookEvent.SessionStart,
					modelName: "Gemini 3 Pro",
				}),
			),
		);

		expect(input.sessionId.isErr()).toBe(true);
	});

	it("treats an explicit null model as unavailable instead of rejecting the payload", () => {
		const input = expectInput(
			parseAntigravityHookStdin(
				JSON.stringify({
					conversationId: "conversation-1",
					hookEventName: AntigravityHookEvent.PreInvocation,
					modelName: null,
					invocationNum: 0,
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

	it("treats a null artifact directory as absent", () => {
		const input = expectInput(
			parseAntigravityHookStdin(
				JSON.stringify({
					conversationId: "conversation-1",
					hookEventName: AntigravityHookEvent.SessionStart,
					modelName: "Gemini 3 Pro",
					artifactDirectoryPath: null,
				}),
			),
		);

		expect(input.artifactDirectoryPath).toBeUndefined();
	});

	it("rethrows a decoding exception that is not a JSON syntax error", () => {
		const spy = vi.spyOn(JSON, "parse").mockImplementation(() => {
			throw new TypeError("unexpected parse defect");
		});
		try {
			expect(() => parseAntigravityHookStdin("{}")).toThrow("unexpected parse defect");
		} finally {
			spy.mockRestore();
		}
	});

	it("returns the malformed-payload failure for undecodable JSON", () => {
		const result = parseAntigravityHookStdin("{not json");

		expect(result.isErr() ? result.error.antigravityInputIssue : null).toBe(AntigravityInputIssue.MalformedPayload);
		expect(result.isErr() ? result.error.context : []).toEqual(["decode_antigravity_stdin"]);
	});

	it.each(["42", "null", '"text"', "[]", "true"])("returns the malformed-payload failure for %s", (stdin) => {
		expect(parseAntigravityHookStdin(stdin).isErr()).toBe(true);
	});

	it("returns the malformed-payload failure for an unregistered event", () => {
		const result = parseAntigravityHookStdin(
			JSON.stringify({ conversationId: "conversation-1", hookEventName: "PostInvocation" }),
		);

		expect(result.isErr()).toBe(true);
	});

	it("returns the malformed-payload failure for a negative invocation number", () => {
		const result = parseAntigravityHookStdin(
			stdinFor({
				conversationId: "conversation-1",
				hookEventName: AntigravityHookEvent.PreInvocation,
				modelName: "Gemini 3 Pro",
				invocationNum: -1,
			}),
		);

		expect(result.isErr()).toBe(true);
	});

	it("returns the malformed-payload failure for a non-integer invocation number", () => {
		const result = parseAntigravityHookStdin(
			stdinFor({
				conversationId: "conversation-1",
				hookEventName: AntigravityHookEvent.PreInvocation,
				modelName: "Gemini 3 Pro",
				invocationNum: 1.5,
			}),
		);

		expect(result.isErr()).toBe(true);
	});

	it("reports a static origin trace", () => {
		const result = parseAntigravityHookStdin("{not json");

		expect(result.isErr() ? result.error.trace.message : null).toBe("antigravity hook payload failed validation");
	});
});

describe("AntigravityHookPayloadSchema", () => {
	it("accepts a protojson payload that omits both default scalars", () => {
		const parsed = AntigravityHookPayloadSchema.safeParse({
			conversationId: "conversation-1",
			hookEventName: AntigravityHookEvent.PreInvocation,
			modelName: "Gemini 3 Pro",
		});

		expect(parsed.success).toBe(true);
	});

	it("rejects a SessionStart without a conversation identifier", () => {
		expect(AntigravityHookPayloadSchema.safeParse({ hookEventName: AntigravityHookEvent.SessionStart }).success).toBe(
			false,
		);
	});
});

describe("AntigravityHookEvent", () => {
	it("declares exactly the two registered events", () => {
		expect(Object.values(AntigravityHookEvent)).toEqual(["SessionStart", "PreInvocation"]);
	});
});
