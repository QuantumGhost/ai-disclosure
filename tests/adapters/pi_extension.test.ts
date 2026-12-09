import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { findExternalImports, listBundleImportSpecifiers } from "../../scripts/build.ts";
import {
	AI_DISCLOSURE_SECTION_KEY,
	type PiBeforeAgentStartEvent,
	type PiBeforeAgentStartHandler,
	type PiExtensionApi,
	type PiExtensionContext,
	type PiExtensionFactory,
	PiHookEvent,
	projectPiModelContext,
	readPiContextSnapshot,
} from "../../src/adapters/pi/_projection.ts";
import aiDisclosureExtension from "../../src/adapters/pi/extension.ts";
import { PI_BUNDLE, REPOSITORY_ROOT } from "../_support.ts";

const PiModuleSchema = z.object({
	default: z.custom<PiExtensionFactory>((candidate) => typeof candidate === "function"),
});

type PiModule = z.infer<typeof PiModuleSchema>;

const PI_BUNDLE_PATH = join(REPOSITORY_ROOT, PI_BUNDLE);

async function loadCommittedExtension(): Promise<PiModule> {
	const imported = await import(pathToFileURL(PI_BUNDLE_PATH).href);
	return PiModuleSchema.parse(imported);
}

interface Harness {
	dispatch(event: PiBeforeAgentStartEvent, context: PiExtensionContext): void;
	readonly thinkingCalls: string[];
}

function createHarness(factory: PiModule["default"], thinkingLevel: string): Harness {
	const thinkingCalls: string[] = [];
	let handler: PiBeforeAgentStartHandler | undefined;
	const api: PiExtensionApi = {
		on: (_event, next) => {
			handler = next;
		},
		getThinkingLevel: () => {
			thinkingCalls.push("getThinkingLevel");
			return thinkingLevel;
		},
	};
	factory(api);
	return {
		thinkingCalls,
		dispatch(event, context) {
			if (handler === undefined) {
				throw new Error("the committed extension registered no handler");
			}
			handler(event, context);
		},
	};
}

function createEvent(sections: Record<string, string> = {}): PiBeforeAgentStartEvent {
	return { type: PiHookEvent.BeforeAgentStart, systemPromptOptions: { sections } };
}

describe("committed Pi extension bundle", () => {
	it("exports a default extension factory", async () => {
		const module = await loadCommittedExtension();

		expect(typeof module.default).toBe("function");
	});

	it("imports only Node.js built-ins", async () => {
		const source = await readFile(PI_BUNDLE_PATH, "utf8");

		expect(findExternalImports(source)).toEqual([]);
		expect(listBundleImportSpecifiers(source)).toEqual(
			listBundleImportSpecifiers(source).filter((specifier) => specifier.startsWith("node:")),
		);
	});

	it("mutates the disclosure section in place for the live model", async () => {
		const module = await loadCommittedExtension();
		const harness = createHarness(module.default, "high");
		const sections: Record<string, string> = { other: "kept" };

		harness.dispatch(createEvent(sections), { model: { id: "gpt-5.1-codex" }, thinkingLevel: "high" });

		expect(sections.other).toBe("kept");
		expect(sections.ai_disclosure).toContain("model:");
		expect(sections.ai_disclosure).toContain("model: gpt-5.1-codex");
	});

	it("replaces the section across a mid-session model switch", async () => {
		const module = await loadCommittedExtension();
		const harness = createHarness(module.default, "medium");
		const sections: Record<string, string> = {};
		const event = createEvent(sections);

		harness.dispatch(event, { model: { id: "gpt-5.1-codex" }, thinkingLevel: "high" });
		harness.dispatch(event, { model: { id: "gpt-5.1-codex-mini" }, thinkingLevel: "low" });

		expect(Object.keys(sections)).toEqual(["ai_disclosure"]);
		expect(sections.ai_disclosure).toContain("model: gpt-5.1-codex-mini");
		expect(sections.ai_disclosure?.match(/<ai_disclosure_model_context>/g)).toHaveLength(1);
	});

	it("never calls a thinking-level method on the extension context", async () => {
		const module = await loadCommittedExtension();
		const harness = createHarness(module.default, "minimal");
		const sections: Record<string, string> = {};
		const context: PiExtensionContext = { model: { id: "gpt-5" } };

		harness.dispatch(createEvent(sections), context);

		expect("getThinkingLevel" in context).toBe(false);
		expect(sections.ai_disclosure).toContain("reasoning_level: minimal");
		expect(harness.thinkingCalls).toEqual(["getThinkingLevel"]);
	});

	it("renders the unavailable state when no model is active", async () => {
		const module = await loadCommittedExtension();
		const harness = createHarness(module.default, "high");
		const sections: Record<string, string> = {};

		harness.dispatch(createEvent(sections), { model: undefined });

		expect(sections.ai_disclosure).toContain("model: unavailable");
	});

	it("does not reference a thinking-level accessor on the context", async () => {
		const source = await readFile(PI_BUNDLE_PATH, "utf8");

		expect(source).not.toContain("context.getThinkingLevel");
		expect(source).not.toContain("ctx.getThinkingLevel");
	});
});

describe("Pi source modules", () => {
	it("projects a live snapshot with a thinking level into the known state", () => {
		const context = projectPiModelContext({ model: "gpt-5.1", thinkingLevel: "high" });

		expect(context).toEqual({ state: "known", model: "gpt-5.1", reasoningLevel: "high" });
	});

	it("projects a snapshot without a thinking level into unknown_reasoning", () => {
		const context = projectPiModelContext({ model: "gpt-5.1", thinkingLevel: null });

		expect(context.state).toBe("unknown_reasoning");
	});

	it("reads the context thinking level without calling the API accessor", () => {
		const harness = createHarness(aiDisclosureExtension, "ignored");

		const snapshot = readPiContextSnapshot(
			{ model: { id: "gpt-5.1" }, thinkingLevel: "medium" },
			{
				on: () => undefined,
				getThinkingLevel: () => {
					harness.thinkingCalls.push("unexpected");
					return "ignored";
				},
			},
		);

		expect(snapshot).toEqual({ model: "gpt-5.1", thinkingLevel: "medium" });
		expect(harness.thinkingCalls).toEqual([]);
	});

	it("reports no model when the extension context has no active model", () => {
		const harness = createHarness(aiDisclosureExtension, "low");

		const snapshot = readPiContextSnapshot(
			{ model: undefined },
			{
				on: () => undefined,
				getThinkingLevel: () => "low",
			},
		);

		expect(snapshot.model).toBeNull();
		expect(harness.thinkingCalls).toEqual([]);
	});

	it("uses the section key that the policy reads", () => {
		expect(AI_DISCLOSURE_SECTION_KEY).toBe("ai_disclosure");
	});

	it("updates the section through the source extension factory", () => {
		const harness = createHarness(aiDisclosureExtension, "low");
		const sections: Record<string, string> = {};
		const event = createEvent(sections);

		harness.dispatch(event, { model: { id: "gpt-5.1" }, thinkingLevel: "high" });

		expect(sections.ai_disclosure).toContain("model:");

		harness.dispatch(event, { model: undefined });

		expect(sections.ai_disclosure).toContain("model: unavailable");
	});

	it("fails open when the source extension cannot write the section", () => {
		const harness = createHarness(aiDisclosureExtension, "low");

		expect(() => {
			harness.dispatch(createEvent(Object.freeze({})), { model: { id: "gpt-5.1" }, thinkingLevel: "high" });
		}).not.toThrow();
	});
});
