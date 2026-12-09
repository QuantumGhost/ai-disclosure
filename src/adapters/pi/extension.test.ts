import { describe, expect, it } from "vitest";
import {
	AI_DISCLOSURE_SECTION_KEY,
	type PiBeforeAgentStartEvent,
	type PiBeforeAgentStartHandler,
	type PiExtensionApi,
	type PiExtensionContext,
	PiHookEvent,
} from "./_projection.ts";
import aiDisclosureExtension from "./extension.ts";

interface Harness {
	dispatch(event: PiBeforeAgentStartEvent, context: PiExtensionContext): void;
	readonly registeredEvents: PiHookEvent[];
	readonly thinkingCalls: string[];
}

function createHarness(thinkingLevel: string | Error = "medium"): Harness {
	const registeredEvents: PiHookEvent[] = [];
	const thinkingCalls: string[] = [];
	let handler: PiBeforeAgentStartHandler | undefined;
	const api: PiExtensionApi = {
		on: (event, next) => {
			registeredEvents.push(event);
			handler = next;
		},
		getThinkingLevel: () => {
			thinkingCalls.push("getThinkingLevel");
			if (thinkingLevel instanceof Error) {
				throw thinkingLevel;
			}
			return thinkingLevel;
		},
	};

	aiDisclosureExtension(api);

	return {
		registeredEvents,
		thinkingCalls,
		dispatch(event, context) {
			if (handler === undefined) {
				throw new Error("the extension did not register a before_agent_start handler");
			}
			handler(event, context);
		},
	};
}

function createEvent(sections: Record<string, string> = {}): PiBeforeAgentStartEvent {
	return { type: PiHookEvent.BeforeAgentStart, systemPromptOptions: { sections } };
}

describe("aiDisclosureExtension", () => {
	it("registers exactly one before_agent_start handler", () => {
		const harness = createHarness();

		expect(harness.registeredEvents).toEqual([PiHookEvent.BeforeAgentStart]);
	});

	it("renders a known context from the live model id and thinking level", () => {
		const harness = createHarness();
		const sections: Record<string, string> = {};
		const context: PiExtensionContext = { model: { id: "gpt-5.1-codex" }, thinkingLevel: "high" };

		harness.dispatch(createEvent(sections), context);

		const block = sections[AI_DISCLOSURE_SECTION_KEY] ?? "";
		expect(block).toContain("model: gpt-5.1-codex");
		expect(block).toContain("reasoning_level: high");
		expect(block).not.toContain("state:");
	});

	it("assigns the disclosure section in place without replacing other sections", () => {
		const harness = createHarness();
		const sections: Record<string, string> = { other: "kept" };

		harness.dispatch(createEvent(sections), { model: { id: "gpt-5" }, thinkingLevel: "low" });

		expect(sections.other).toBe("kept");
		expect(Object.keys(sections).sort()).toEqual([AI_DISCLOSURE_SECTION_KEY, "other"]);
	});

	it("falls back to the API accessor when the context omits the thinking level", () => {
		const harness = createHarness("minimal");
		const sections: Record<string, string> = {};

		harness.dispatch(createEvent(sections), { model: { id: "gpt-5" } });

		const block = sections[AI_DISCLOSURE_SECTION_KEY] ?? "";
		expect(block).toContain("model: gpt-5");
		expect(block).toContain("reasoning_level: minimal");
		expect(harness.thinkingCalls).toEqual(["getThinkingLevel"]);
	});

	it("never calls a thinking-level method on the extension context", () => {
		const harness = createHarness("low");
		const sections: Record<string, string> = {};
		const contextWithoutMethod: PiExtensionContext = { model: { id: "gpt-5" } };

		harness.dispatch(createEvent(sections), contextWithoutMethod);

		expect("getThinkingLevel" in contextWithoutMethod).toBe(false);
		expect(sections[AI_DISCLOSURE_SECTION_KEY]).toContain("reasoning_level: low");
	});

	it("renders unknown_reasoning when no thinking level is available", () => {
		const harness = createHarness(new Error("no thinking level"));
		const sections: Record<string, string> = {};

		harness.dispatch(createEvent(sections), { model: { id: "gpt-5" } });

		const block = sections[AI_DISCLOSURE_SECTION_KEY] ?? "";
		expect(block).toContain("model: gpt-5");
		expect(block).toContain("Never invent or mention a reasoning level.");
		expect(block).not.toContain("reasoning_level:");
	});

	it("renders unavailable when no model is active", () => {
		const harness = createHarness();
		const sections: Record<string, string> = {};

		harness.dispatch(createEvent(sections), { model: undefined });

		const block = sections[AI_DISCLOSURE_SECTION_KEY] ?? "";
		expect(block).toContain("model: unavailable");
		expect(block).toContain("reason: missing");
	});

	it("replaces the section in place after a mid-session model switch", () => {
		const harness = createHarness();
		const sections: Record<string, string> = {};
		const event = createEvent(sections);

		harness.dispatch(event, { model: { id: "gpt-5" }, thinkingLevel: "high" });
		const first = sections[AI_DISCLOSURE_SECTION_KEY] ?? "";

		harness.dispatch(event, { model: { id: "gpt-5-mini" }, thinkingLevel: "low" });
		const second = sections[AI_DISCLOSURE_SECTION_KEY] ?? "";

		expect(Object.keys(sections)).toEqual([AI_DISCLOSURE_SECTION_KEY]);
		expect(first).toContain("model: gpt-5");
		expect(second).toContain("model: gpt-5-mini");
		expect(second).not.toContain("model: gpt-5\n");
		expect(second.match(/<ai_disclosure_model_context>/g)?.length).toBe(1);
	});

	it("does not accumulate copies across repeated runs", () => {
		const harness = createHarness();
		const sections: Record<string, string> = {};
		const event = createEvent(sections);

		for (let run = 0; run < 3; run += 1) {
			harness.dispatch(event, { model: { id: "gpt-5" }, thinkingLevel: "high" });
		}

		const block = sections[AI_DISCLOSURE_SECTION_KEY] ?? "";
		expect(block.match(/^model: /gm)?.length).toBe(1);
	});

	it("uses the pure model id even when the model reference carries a provider", () => {
		const harness = createHarness();
		const sections: Record<string, string> = {};
		const model = { id: "claude-sonnet-4-5", provider: "anthropic" };

		harness.dispatch(createEvent(sections), { model, thinkingLevel: "medium" });

		const block = sections[AI_DISCLOSURE_SECTION_KEY] ?? "";
		expect(block).toContain("model: claude-sonnet-4-5");
		expect(block).not.toContain("anthropic");
	});

	it("fails open when the section cannot be written", () => {
		const harness = createHarness();
		const sections: Record<string, string> = Object.freeze({});

		expect(() => {
			harness.dispatch(createEvent(sections), { model: { id: "gpt-5" }, thinkingLevel: "high" });
		}).not.toThrow();
		expect(sections).toEqual({});
	});
});
