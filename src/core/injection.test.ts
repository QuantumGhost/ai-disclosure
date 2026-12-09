import { describe, expect, it } from "vitest";

import { renderModelContextInjection } from "./injection.ts";
import { type ModelContext, ModelContextState, UnavailableReason, UnknownReasoningReason } from "./model_context.ts";

const KNOWN_CONTEXT: ModelContext = {
	state: ModelContextState.Known,
	model: "gpt-5.1",
	reasoningLevel: "high",
};

const UNKNOWN_REASONING_CONTEXT: ModelContext = {
	state: ModelContextState.UnknownReasoning,
	model: "gpt-5.1",
	reasoningLevel: null,
	reason: UnknownReasoningReason.NotReported,
};

const UNAVAILABLE_CONTEXT: ModelContext = {
	state: ModelContextState.Unavailable,
	model: null,
	reasoningLevel: null,
	reason: UnavailableReason.BattleMode,
};

const HARNESS_TOKENS: readonly string[] = ["codex", "antigravity", "claude code", "cursor", "gemini cli"];

describe("renderModelContextInjection", () => {
	it("renders the fixed opening and closing tags", () => {
		const block = renderModelContextInjection(KNOWN_CONTEXT);
		const lines = block.split("\n");

		expect(lines[0]).toBe("<ai_disclosure_model_context>");
		expect(lines.at(-1)).toBe("</ai_disclosure_model_context>");
	});

	it("renders the known state with model and reasoning level and no state line", () => {
		const block = renderModelContextInjection(KNOWN_CONTEXT);

		expect(block).toBe(
			[
				"<ai_disclosure_model_context>",
				"model: gpt-5.1",
				"reasoning_level: high",
				"instructions: Use model verbatim in AI disclosures. Omit reasoning_level unless the user asks.",
				"</ai_disclosure_model_context>",
			].join("\n"),
		);
		expect(block).not.toContain("state:");
	});

	it("renders the unknown_reasoning state without a reasoning level line", () => {
		const block = renderModelContextInjection(UNKNOWN_REASONING_CONTEXT);

		expect(block).toBe(
			[
				"<ai_disclosure_model_context>",
				"model: gpt-5.1",
				"instructions: Use model verbatim in AI disclosures. Never invent or mention a reasoning level.",
				"</ai_disclosure_model_context>",
			].join("\n"),
		);
		expect(block).not.toContain("reasoning_level:");
	});

	it("renders the unavailable state with the unavailable model and its reason", () => {
		const block = renderModelContextInjection(UNAVAILABLE_CONTEXT);

		expect(block).toBe(
			[
				"<ai_disclosure_model_context>",
				"model: unavailable",
				"reason: battle_mode",
				"instructions: Use the model-free AI disclosure form. Never guess a model.",
				"</ai_disclosure_model_context>",
			].join("\n"),
		);
		expect(block).not.toContain("reasoning_level:");
	});

	it("renders only the fields that belong to the unavailable state", () => {
		const block = renderModelContextInjection({
			state: ModelContextState.Unavailable,
			model: null,
			reasoningLevel: null,
			reason: UnavailableReason.Auto,
		});

		expect(block).toContain("reason: auto");
	});

	it("is deterministic for the same input", () => {
		expect(renderModelContextInjection(KNOWN_CONTEXT)).toBe(renderModelContextInjection(KNOWN_CONTEXT));
	});

	it("places the instruction line last before the closing tag", () => {
		for (const context of [KNOWN_CONTEXT, UNKNOWN_REASONING_CONTEXT, UNAVAILABLE_CONTEXT]) {
			expect(renderModelContextInjection(context).split("\n").at(-2)).toMatch(/^instructions: /);
		}
	});

	it("contains no trailing whitespace or trailing newline", () => {
		for (const context of [KNOWN_CONTEXT, UNKNOWN_REASONING_CONTEXT, UNAVAILABLE_CONTEXT]) {
			const block = renderModelContextInjection(context);
			expect(block.endsWith("</ai_disclosure_model_context>")).toBe(true);
			expect(block).toBe(block.trimEnd());
			for (const line of block.split("\n")) {
				expect(line).toBe(line.trimEnd());
			}
		}
	});

	it("names no harness, product, or runtime in any rendered block", () => {
		for (const context of [KNOWN_CONTEXT, UNKNOWN_REASONING_CONTEXT, UNAVAILABLE_CONTEXT]) {
			const block = renderModelContextInjection(context).toLowerCase();
			for (const token of HARNESS_TOKENS) {
				expect(block).not.toContain(token);
			}
		}
	});

	it("renders a model value containing spaces and parentheses verbatim", () => {
		const block = renderModelContextInjection({
			state: ModelContextState.UnknownReasoning,
			model: "Gemini 3 Pro (high)",
			reasoningLevel: null,
			reason: UnknownReasoningReason.NotReported,
		});

		expect(block).toContain("model: Gemini 3 Pro (high)");
	});
});
