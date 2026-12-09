import { describe, expect, it } from "vitest";

import {
	type ModelContext,
	ModelContextState,
	normalizeModelContext,
	UnavailableReason,
	UnknownReasoningReason,
} from "./model_context.ts";

const NO_REASONING = { model: "gpt-5", reasoningLevel: null, battleMode: false };

describe("ModelContextState", () => {
	it("declares exactly the three wire values", () => {
		expect(Object.values(ModelContextState)).toEqual(["known", "unknown_reasoning", "unavailable"]);
	});

	it("names the middle member unknown_reasoning rather than unknown", () => {
		expect(ModelContextState.UnknownReasoning).toBe("unknown_reasoning");
	});
});

describe("normalizeModelContext", () => {
	it("produces known when a model and a reasoning level are present", () => {
		const context = normalizeModelContext({
			model: "gpt-5",
			reasoningLevel: "high",
			battleMode: false,
		});

		expect(context.state).toBe(ModelContextState.Known);
		expect(context.model).toBe("gpt-5");
		expect(context.reasoningLevel).toBe("high");
	});

	it("produces unknown_reasoning when only a model is present", () => {
		const context = normalizeModelContext(NO_REASONING);

		expect(context.state).toBe(ModelContextState.UnknownReasoning);
		expect(context).toMatchObject({
			model: "gpt-5",
			reasoningLevel: null,
			reason: UnknownReasoningReason.NotReported,
		});
	});

	it("produces unknown_reasoning when the reported reasoning level is blank", () => {
		const context = normalizeModelContext({ model: "gpt-5", reasoningLevel: "   ", battleMode: false });

		expect(context.state).toBe(ModelContextState.UnknownReasoning);
	});

	it("produces unavailable when no model is reported", () => {
		const context = normalizeModelContext({ model: null, reasoningLevel: "high", battleMode: false });

		expect(context).toEqual({
			state: ModelContextState.Unavailable,
			model: null,
			reasoningLevel: null,
			reason: UnavailableReason.Missing,
		});
	});

	it("produces unavailable for an empty model", () => {
		const context = normalizeModelContext({ model: "", reasoningLevel: null, battleMode: false });

		expect(context.state).toBe(ModelContextState.Unavailable);
	});

	it("produces unavailable for a whitespace-only model", () => {
		const context = normalizeModelContext({ model: " \t ", reasoningLevel: "high", battleMode: false });

		expect(context.state).toBe(ModelContextState.Unavailable);
	});

	it("produces unavailable for the routing policy value auto", () => {
		const context = normalizeModelContext({ model: "auto", reasoningLevel: null, battleMode: false });

		expect(context).toEqual({
			state: ModelContextState.Unavailable,
			model: null,
			reasoningLevel: null,
			reason: UnavailableReason.Auto,
		});
	});

	it("rejects auto regardless of case and surrounding whitespace", () => {
		for (const model of ["AUTO", "Auto", " auto ", "aUtO"]) {
			const context = normalizeModelContext({ model, reasoningLevel: "high", battleMode: false });

			expect(context.state).toBe(ModelContextState.Unavailable);
			expect(context.state === ModelContextState.Unavailable ? context.reason : null).toBe(UnavailableReason.Auto);
		}
	});

	it("produces unavailable for a battle-mode invocation regardless of the model", () => {
		const context = normalizeModelContext({ model: "gpt-5", reasoningLevel: "high", battleMode: true });

		expect(context).toEqual({
			state: ModelContextState.Unavailable,
			model: null,
			reasoningLevel: null,
			reason: UnavailableReason.BattleMode,
		});
	});

	it("keeps a vendor effort suffix verbatim", () => {
		const context = normalizeModelContext({
			model: "Gemini 3 Pro (high)",
			reasoningLevel: "high",
			battleMode: false,
		});

		expect(context.model).toBe("Gemini 3 Pro (high)");
	});

	it("keeps a bracketed variant suffix verbatim without stripping the family", () => {
		const context = normalizeModelContext({
			model: "claude-sonnet-4-5[1m]",
			reasoningLevel: null,
			battleMode: false,
		});

		expect(context.model).toBe("claude-sonnet-4-5[1m]");
	});

	it("produces every state as a value constructed only by the normalizer", () => {
		const contexts: readonly ModelContext[] = [
			normalizeModelContext({ model: "gpt-5", reasoningLevel: "high", battleMode: false }),
			normalizeModelContext(NO_REASONING),
			normalizeModelContext({ model: null, reasoningLevel: null, battleMode: false }),
		];

		expect(contexts.map((context) => context.state)).toEqual([
			ModelContextState.Known,
			ModelContextState.UnknownReasoning,
			ModelContextState.Unavailable,
		]);
	});
});
