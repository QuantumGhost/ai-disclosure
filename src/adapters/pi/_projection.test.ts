import { describe, expect, it } from "vitest";

import { ModelContextState, UnavailableReason, UnknownReasoningReason } from "../../core/model_context.ts";
import {
	AI_DISCLOSURE_SECTION_KEY,
	type PiContextSnapshot,
	type PiExtensionApi,
	type PiExtensionContext,
	projectPiModelContext,
	readPiContextSnapshot,
} from "./_projection.ts";

interface FakeApi {
	readonly api: PiExtensionApi;
	readonly thinkingCalls: string[];
}

function createApi(thinkingLevel: string | Error = "medium"): FakeApi {
	const thinkingCalls: string[] = [];
	const api: PiExtensionApi = {
		on: () => undefined,
		getThinkingLevel: () => {
			thinkingCalls.push("getThinkingLevel");
			if (thinkingLevel instanceof Error) {
				throw thinkingLevel;
			}
			return thinkingLevel;
		},
	};
	return { api, thinkingCalls };
}

describe("AI_DISCLOSURE_SECTION_KEY", () => {
	it("is the stable section key", () => {
		expect(AI_DISCLOSURE_SECTION_KEY).toBe("ai_disclosure");
	});
});

describe("readPiContextSnapshot", () => {
	it("reads the pure model id and the context thinking level", () => {
		const { api, thinkingCalls } = createApi();
		const context: PiExtensionContext = { model: { id: "gpt-5.1-codex" }, thinkingLevel: "high" };

		const snapshot = readPiContextSnapshot(context, api);

		expect(snapshot).toEqual({ model: "gpt-5.1-codex", thinkingLevel: "high" });
		expect(thinkingCalls).toEqual([]);
	});

	it("uses the model id verbatim with no provider prefix", () => {
		const { api } = createApi();
		const model = { id: "claude-sonnet-4-5", provider: "anthropic" };
		const context: PiExtensionContext = { model, thinkingLevel: "medium" };

		const snapshot = readPiContextSnapshot(context, api);

		expect(snapshot.model).toBe("claude-sonnet-4-5");
	});

	it("falls back to the API accessor when the context omits the thinking level", () => {
		const { api, thinkingCalls } = createApi("low");
		const context: PiExtensionContext = { model: { id: "gpt-5" } };

		const snapshot = readPiContextSnapshot(context, api);

		expect(snapshot.thinkingLevel).toBe("low");
		expect(thinkingCalls).toEqual(["getThinkingLevel"]);
	});

	it("reports a null thinking level when the accessor throws", () => {
		const { api } = createApi(new Error("no thinking level"));
		const context: PiExtensionContext = { model: { id: "gpt-5" } };

		const snapshot = readPiContextSnapshot(context, api);

		expect(snapshot.thinkingLevel).toBeNull();
	});

	it("reports a null thinking level when the accessor returns undefined at runtime", () => {
		const calls: string[] = [];
		const api: PiExtensionApi = {
			on: () => undefined,
			getThinkingLevel: () => {
				calls.push("getThinkingLevel");
				return undefined;
			},
		};
		const context: PiExtensionContext = { model: { id: "gpt-5.1-codex" } };

		const snapshot = readPiContextSnapshot(context, api);

		expect(snapshot).toEqual({ model: "gpt-5.1-codex", thinkingLevel: null });
		expect(calls).toEqual(["getThinkingLevel"]);
	});

	it("keeps the model usable when the runtime exposes no thinking-level accessor", () => {
		const api: PiExtensionApi = { on: () => undefined };
		const context: PiExtensionContext = { model: { id: "claude-sonnet-4-5" } };

		const snapshot = readPiContextSnapshot(context, api);
		const projected = projectPiModelContext(snapshot);

		expect(projected.state).toBe(ModelContextState.UnknownReasoning);
		expect(projected.model).toBe("claude-sonnet-4-5");
		if (projected.state === ModelContextState.UnknownReasoning) {
			expect(projected.reason).toBe(UnknownReasoningReason.NotReported);
		}
	});

	it("reports a null model when no model is active", () => {
		const { api } = createApi();

		const snapshot = readPiContextSnapshot({ model: undefined }, api);

		expect(snapshot.model).toBeNull();
	});

	it("never calls the accessor when the context reports a thinking level", () => {
		const { api, thinkingCalls } = createApi("low");

		readPiContextSnapshot({ model: { id: "gpt-5" }, thinkingLevel: "high" }, api);

		expect(thinkingCalls).toEqual([]);
	});
});

describe("projectPiModelContext", () => {
	function snapshot(model: string | null, thinkingLevel: string | null): PiContextSnapshot {
		return { model, thinkingLevel };
	}

	it("produces known when the model and thinking level are present", () => {
		const context = projectPiModelContext(snapshot("gpt-5.1-codex", "high"));

		expect(context).toEqual({
			state: ModelContextState.Known,
			model: "gpt-5.1-codex",
			reasoningLevel: "high",
		});
	});

	it("produces unknown_reasoning when the thinking level is absent", () => {
		const context = projectPiModelContext(snapshot("gpt-5.1-codex", null));

		expect(context).toEqual({
			state: ModelContextState.UnknownReasoning,
			model: "gpt-5.1-codex",
			reasoningLevel: null,
			reason: UnknownReasoningReason.NotReported,
		});
	});

	it("produces unavailable when no model is active", () => {
		const context = projectPiModelContext(snapshot(null, "high"));

		expect(context).toEqual({
			state: ModelContextState.Unavailable,
			model: null,
			reasoningLevel: null,
			reason: UnavailableReason.Missing,
		});
	});

	it("produces unavailable for the routing policy value auto", () => {
		const context = projectPiModelContext(snapshot("auto", "high"));

		expect(context.state).toBe(ModelContextState.Unavailable);
		expect(context.state === ModelContextState.Unavailable ? context.reason : null).toBe(UnavailableReason.Auto);
	});

	it("produces unavailable for a blank model", () => {
		const context = projectPiModelContext(snapshot("  ", "high"));

		expect(context.state).toBe(ModelContextState.Unavailable);
	});
});
