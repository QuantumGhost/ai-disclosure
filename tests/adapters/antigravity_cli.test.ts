import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createDedupeStore } from "../../src/adapters/_state_store.ts";
import { handleAntigravityHook } from "../../src/adapters/antigravity/hook.ts";
import { parseSessionId } from "../../src/core/dedupe.ts";
import {
	ANTIGRAVITY_BUNDLE,
	createTempDirectory,
	parseAntigravityEnvelope,
	REPOSITORY_ROOT,
	removeDirectory,
	runModule,
} from "../_support.ts";

const temporaryRoots: string[] = [];

async function tempRoot(): Promise<string> {
	const root = await createTempDirectory("ai-disclosure-antigravity-");
	temporaryRoots.push(root);
	return root;
}

afterEach(async () => {
	await Promise.all(temporaryRoots.splice(0).map((root) => removeDirectory(root)));
});

interface AntigravityPayload {
	readonly conversationId: string;
	readonly hookEventName: string;
	readonly modelName?: string;
	readonly isBattleMode?: boolean;
	readonly invocationNum?: number;
	readonly artifactDirectoryPath?: string;
}

function stdinFor(payload: AntigravityPayload): string {
	return JSON.stringify(payload);
}

interface PreInvocationOverrides {
	readonly conversationId?: string;
	readonly invocationNum?: number;
	readonly isBattleMode?: boolean;
}

function preInvocation(model: string, overrides: PreInvocationOverrides = {}): string {
	return stdinFor({
		conversationId: "conv-1",
		hookEventName: "PreInvocation",
		modelName: model,
		invocationNum: 0,
		...overrides,
	});
}

describe("Antigravity hook module", () => {
	it("injects on the first invocation of a turn and deduplicates the next", async () => {
		const root = await tempRoot();
		const parsed = parseSessionId("conv-1");
		if (parsed.isErr()) {
			throw new Error("fixture identifier must be valid");
		}
		const store = createDedupeStore({ candidates: [root] });
		const createStore = () => store;

		const first = await handleAntigravityHook(preInvocation("Gemini 3 Pro (high)"), createStore);
		const second = await handleAntigravityHook(preInvocation("Gemini 3 Pro (high)"), createStore);

		expect(parseAntigravityEnvelope(first.stdout).injectSteps[0]?.systemMessage.systemMessage).toContain(
			"model: Gemini 3 Pro (high)",
		);
		expect(second.stdout).toBe("{}");
		expect(await readdir(root)).toEqual(["conv-1.json"]);
	});

	it("re-injects a new user turn that switched models", async () => {
		const root = await tempRoot();
		const store = createDedupeStore({ candidates: [root] });
		await handleAntigravityHook(preInvocation("Gemini 3 Pro"), () => store);

		const switched = await handleAntigravityHook(preInvocation("Claude Sonnet 4.5"), () => store);

		expect(parseAntigravityEnvelope(switched.stdout).injectSteps[0]?.systemMessage.systemMessage).toContain(
			"model: Claude Sonnet 4.5",
		);
	});

	it("always injects SessionStart against a matching record", async () => {
		const root = await tempRoot();
		const store = createDedupeStore({ candidates: [root] });
		await handleAntigravityHook(preInvocation("Gemini 3 Pro"), () => store);

		const started = await handleAntigravityHook(
			stdinFor({ conversationId: "conv-1", hookEventName: "SessionStart", modelName: "Gemini 3 Pro" }),
			() => store,
		);

		expect(parseAntigravityEnvelope(started.stdout).injectSteps[0]?.systemMessage.systemMessage).toContain(
			"model: Gemini 3 Pro",
		);
	});

	it("renders unavailable battle-mode context through the direct pipeline", async () => {
		const root = await tempRoot();
		const createStore = () => createDedupeStore({ candidates: [root] });

		const outcome = await handleAntigravityHook(preInvocation("Gemini 3 Pro", { isBattleMode: true }), createStore);

		expect(parseAntigravityEnvelope(outcome.stdout).injectSteps[0]?.systemMessage.systemMessage).toContain(
			"reason: battle_mode",
		);
	});

	it("renders unavailable for the auto routing value", async () => {
		const root = await tempRoot();
		const createStore = () => createDedupeStore({ candidates: [root] });

		const outcome = await handleAntigravityHook(preInvocation("auto"), createStore);

		expect(parseAntigravityEnvelope(outcome.stdout).injectSteps[0]?.systemMessage.systemMessage).toContain(
			"reason: auto",
		);
	});

	it("renders unavailable when no model name is reported", async () => {
		const root = await tempRoot();
		const createStore = () => createDedupeStore({ candidates: [root] });

		const outcome = await handleAntigravityHook(
			stdinFor({ conversationId: "conv-1", hookEventName: "PreInvocation", invocationNum: 0 }),
			createStore,
		);

		expect(parseAntigravityEnvelope(outcome.stdout).injectSteps[0]?.systemMessage.systemMessage).toContain(
			"reason: missing",
		);
	});

	it("emits the empty envelope for malformed stdin through the direct pipeline", async () => {
		const root = await tempRoot();
		const createStore = () => createDedupeStore({ candidates: [root] });

		const outcome = await handleAntigravityHook("{not json", createStore);

		expect(outcome.stdout).toBe("{}");
		expect(outcome.stderr).toEqual([]);
	});

	it("emits the empty envelope for an unregistered event through the direct pipeline", async () => {
		const root = await tempRoot();
		const createStore = () => createDedupeStore({ candidates: [root] });

		const outcome = await handleAntigravityHook(
			stdinFor({ conversationId: "conv-1", hookEventName: "PostInvocation" }),
			createStore,
		);

		expect(outcome.stdout).toBe("{}");
	});

	it("still injects and logs exactly one state diagnostic when the state directory is unavailable", async () => {
		const root = await tempRoot();
		const notADirectory = join(root, "file");
		await writeFile(notADirectory, "content", "utf8");
		const createStore = () => createDedupeStore({ candidates: [join(notADirectory, "nested")] });

		const outcome = await handleAntigravityHook(preInvocation("Gemini 3 Pro"), createStore);

		expect(parseAntigravityEnvelope(outcome.stdout).injectSteps).toHaveLength(1);
		expect(outcome.stderr).toEqual([
			"ai-disclosure hook: dedupe state could not be read; the injected context was not persisted",
		]);
	});

	it("skips a follow-up tool round without touching the state directory", async () => {
		const root = await tempRoot();
		const store = createDedupeStore({ candidates: [root] });
		await handleAntigravityHook(preInvocation("Gemini 3 Pro"), () => store);
		const before = await readdir(root);

		const followUp = await handleAntigravityHook(preInvocation("Gemini 3 Pro", { invocationNum: 2 }), () => store);

		expect(followUp.stdout).toBe("{}");
		expect(await readdir(root)).toEqual(before);
	});
});

describe("committed Antigravity bundle", () => {
	it("injects on SessionStart through the real process boundary", async () => {
		const root = await tempRoot();

		const result = runModule(join(REPOSITORY_ROOT, ANTIGRAVITY_BUNDLE), {
			stdin: stdinFor({
				conversationId: "conv-1",
				hookEventName: "SessionStart",
				modelName: "Gemini 3 Pro (high)",
				artifactDirectoryPath: root,
			}),
			env: { PLUGIN_DATA: root },
			cwd: root,
		});

		expect(result.status).toBe(0);
		expect(result.stderr).toBe("");
		const envelope = parseAntigravityEnvelope(result.stdout);
		expect(envelope.injectSteps[0]?.systemMessage.systemMessage).toContain("model: Gemini 3 Pro (high)");
		expect(await readdir(root)).toContain("conv-1.json");
	});

	it("emits the empty envelope for a repeated pre-invocation", async () => {
		const root = await tempRoot();
		const run = (stdin: string) =>
			runModule(join(REPOSITORY_ROOT, ANTIGRAVITY_BUNDLE), { stdin, env: { PLUGIN_DATA: root }, cwd: root });
		run(preInvocation("Gemini 3 Pro"));

		const repeated = run(preInvocation("Gemini 3 Pro"));

		expect(repeated.status).toBe(0);
		expect(repeated.stdout).toBe("{}");
		expect(repeated.stderr).toBe("");
	});

	it("emits the empty envelope for invocationNum greater than zero", async () => {
		const root = await tempRoot();

		const result = runModule(join(REPOSITORY_ROOT, ANTIGRAVITY_BUNDLE), {
			stdin: preInvocation("Gemini 3 Pro", { invocationNum: 3 }),
			env: { PLUGIN_DATA: root },
			cwd: root,
		});

		expect(result.stdout).toBe("{}");
		expect(await readdir(root)).toEqual([]);
	});

	it("treats an omitted invocationNum as the first invocation", async () => {
		const root = await tempRoot();

		const result = runModule(join(REPOSITORY_ROOT, ANTIGRAVITY_BUNDLE), {
			stdin: stdinFor({ conversationId: "conv-1", hookEventName: "PreInvocation", modelName: "Gemini 3 Pro" }),
			env: { PLUGIN_DATA: root },
			cwd: root,
		});

		expect(parseAntigravityEnvelope(result.stdout).injectSteps).toHaveLength(1);
	});

	it("injects the unavailable battle-mode block and re-injects a single model on the next turn", async () => {
		const root = await tempRoot();
		const run = (stdin: string) =>
			runModule(join(REPOSITORY_ROOT, ANTIGRAVITY_BUNDLE), { stdin, env: { PLUGIN_DATA: root }, cwd: root });

		const battle = run(preInvocation("Gemini 3 Pro", { isBattleMode: true }));
		const single = run(preInvocation("Gemini 3 Pro", { isBattleMode: false }));

		expect(parseAntigravityEnvelope(battle.stdout).injectSteps[0]?.systemMessage.systemMessage).toContain(
			"reason: battle_mode",
		);
		expect(parseAntigravityEnvelope(single.stdout).injectSteps[0]?.systemMessage.systemMessage).toContain("model:");
	});

	it("emits the empty envelope for malformed stdin", async () => {
		const root = await tempRoot();

		const result = runModule(join(REPOSITORY_ROOT, ANTIGRAVITY_BUNDLE), {
			stdin: "{not json",
			env: { PLUGIN_DATA: root },
			cwd: root,
		});

		expect(result.status).toBe(0);
		expect(result.stdout).toBe("{}");
		expect(result.stderr).toBe("");
	});

	it("still injects and logs one static diagnostic for an invalid conversation identifier", async () => {
		const root = await tempRoot();

		const result = runModule(join(REPOSITORY_ROOT, ANTIGRAVITY_BUNDLE), {
			stdin: stdinFor({
				conversationId: "../escape",
				hookEventName: "PreInvocation",
				modelName: "Gemini 3 Pro",
				invocationNum: 0,
			}),
			env: { PLUGIN_DATA: root },
			cwd: root,
		});

		expect(result.status).toBe(0);
		expect(parseAntigravityEnvelope(result.stdout).injectSteps).toHaveLength(1);
		expect(result.stderr.trim()).toBe(
			"ai-disclosure hook: session identifier rejected; the injected context was not persisted",
		);
		expect(await readdir(root)).toEqual([]);
	});

	it("stores state under the artifact scratch directory when PLUGIN_DATA is absent", async () => {
		const root = await tempRoot();
		const artifact = join(root, "workspace");

		const result = runModule(join(REPOSITORY_ROOT, ANTIGRAVITY_BUNDLE), {
			stdin: stdinFor({
				conversationId: "conv-1",
				hookEventName: "SessionStart",
				modelName: "Gemini 3 Pro",
				artifactDirectoryPath: artifact,
			}),
			env: { PLUGIN_DATA: undefined },
			cwd: root,
		});

		expect(parseAntigravityEnvelope(result.stdout).injectSteps).toHaveLength(1);
		expect(await readdir(join(artifact, "scratch"))).toEqual(["conv-1.json"]);
	});

	it("runs from a working directory with no installed dependencies", async () => {
		const root = await tempRoot();

		const result = runModule(join(REPOSITORY_ROOT, ANTIGRAVITY_BUNDLE), {
			stdin: preInvocation("Gemini 3 Pro"),
			env: { PLUGIN_DATA: root },
			cwd: root,
		});

		expect(result.status).toBe(0);
		expect(parseAntigravityEnvelope(result.stdout).injectSteps.length).toBeGreaterThan(0);
	});
});
