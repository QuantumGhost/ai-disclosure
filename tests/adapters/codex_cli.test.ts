import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createDedupeStore } from "../../src/adapters/_state_store.ts";
import { handleCodexHook } from "../../src/adapters/codex/hook.ts";
import { DedupeRecordSchema, parseRecord } from "../../src/core/dedupe.ts";
import {
	CODEX_BUNDLE,
	createTempDirectory,
	parseCodexEnvelope,
	REPOSITORY_ROOT,
	removeDirectory,
	runModule,
} from "../_support.ts";

const temporaryRoots: string[] = [];

async function tempRoot(): Promise<string> {
	const root = await createTempDirectory("ai-disclosure-codex-");
	temporaryRoots.push(root);
	return root;
}

afterEach(async () => {
	await Promise.all(temporaryRoots.splice(0).map((root) => removeDirectory(root)));
});

interface CodexPayload {
	readonly session_id: string;
	readonly hook_event_name: string;
	readonly model?: string;
	readonly source?: string;
}

function stdinFor(payload: CodexPayload): string {
	return JSON.stringify(payload);
}

function userPrompt(model: string, sessionId = "session-1"): string {
	return stdinFor({ session_id: sessionId, hook_event_name: "UserPromptSubmit", model });
}

function sessionStart(source: string, model: string, sessionId = "session-1"): string {
	return stdinFor({ session_id: sessionId, hook_event_name: "SessionStart", model, source });
}

describe("Codex hook module", () => {
	it("injects on the first invocation and deduplicates the second", async () => {
		const root = await tempRoot();
		const store = createDedupeStore({ candidates: [root] });

		const first = await handleCodexHook(userPrompt("gpt-5.1-codex"), store);
		const second = await handleCodexHook(userPrompt("gpt-5.1-codex"), store);

		expect(parseCodexEnvelope(first.stdout).hookSpecificOutput.additionalContext).toContain("model: gpt-5.1-codex");
		expect(second.stdout).toBe("{}");
		expect(await readdir(root)).toEqual(["session-1.json"]);
	});

	it("re-injects after a model switch in one session", async () => {
		const root = await tempRoot();
		const store = createDedupeStore({ candidates: [root] });
		await handleCodexHook(userPrompt("gpt-5.1-codex"), store);

		const switched = await handleCodexHook(userPrompt("gpt-5.1-codex-mini"), store);

		expect(parseCodexEnvelope(switched.stdout).hookSpecificOutput.additionalContext).toContain(
			"model: gpt-5.1-codex-mini",
		);
	});

	it("force-re-injects a startup session start against a matching record", async () => {
		const root = await tempRoot();
		const store = createDedupeStore({ candidates: [root] });
		await handleCodexHook(userPrompt("gpt-5.1-codex"), store);

		const started = await handleCodexHook(sessionStart("startup", "gpt-5.1-codex"), store);

		expect(parseCodexEnvelope(started.stdout).hookSpecificOutput.hookEventName).toBe("SessionStart");
	});

	it("carries a rejected session identifier through the direct pipeline", async () => {
		const root = await tempRoot();
		const store = createDedupeStore({ candidates: [root] });

		const outcome = await handleCodexHook(
			stdinFor({ session_id: "../../escape", hook_event_name: "UserPromptSubmit", model: "gpt-5" }),
			store,
		);

		expect(parseCodexEnvelope(outcome.stdout).hookSpecificOutput.additionalContext).toContain("model: gpt-5");
		expect(outcome.stderr).toEqual([
			"ai-disclosure hook: session identifier rejected; the injected context was not persisted",
		]);
	});

	it("still injects and logs exactly one state diagnostic when the state directory is unavailable", async () => {
		const root = await tempRoot();
		const notADirectory = join(root, "file");
		await writeFile(notADirectory, "content", "utf8");
		const store = createDedupeStore({ candidates: [join(notADirectory, "nested")] });

		const outcome = await handleCodexHook(userPrompt("gpt-5"), store);

		expect(parseCodexEnvelope(outcome.stdout).hookSpecificOutput.additionalContext).toContain("model: gpt-5");
		expect(outcome.stderr).toEqual([
			"ai-disclosure hook: dedupe state could not be read; the injected context was not persisted",
		]);
	});

	it("emits the empty envelope for malformed stdin through the direct pipeline", async () => {
		const root = await tempRoot();
		const store = createDedupeStore({ candidates: [root] });

		const outcome = await handleCodexHook("{not json", store);

		expect(outcome.stdout).toBe("{}");
		expect(outcome.stderr).toEqual([]);
	});

	it("emits the empty envelope for an unregistered event through the direct pipeline", async () => {
		const root = await tempRoot();
		const store = createDedupeStore({ candidates: [root] });

		const outcome = await handleCodexHook(
			stdinFor({ session_id: "session-1", hook_event_name: "PreToolUse", model: "gpt-5" }),
			store,
		);

		expect(outcome.stdout).toBe("{}");
	});

	it("renders unavailable when the payload reports no model", async () => {
		const root = await tempRoot();
		const store = createDedupeStore({ candidates: [root] });

		const outcome = await handleCodexHook(
			stdinFor({ session_id: "session-1", hook_event_name: "UserPromptSubmit" }),
			store,
		);

		expect(parseCodexEnvelope(outcome.stdout).hookSpecificOutput.additionalContext).toContain("model: unavailable");
		expect(parseCodexEnvelope(outcome.stdout).hookSpecificOutput.additionalContext).toContain("reason: missing");
	});

	it("renders unavailable for the auto routing value", async () => {
		const root = await tempRoot();
		const store = createDedupeStore({ candidates: [root] });

		const outcome = await handleCodexHook(userPrompt("auto"), store);

		expect(parseCodexEnvelope(outcome.stdout).hookSpecificOutput.additionalContext).toContain("reason: auto");
	});

	it("keeps an effort suffix verbatim", async () => {
		const root = await tempRoot();
		const store = createDedupeStore({ candidates: [root] });

		const outcome = await handleCodexHook(userPrompt("gpt-5.1-codex-max (xhigh)"), store);

		expect(parseCodexEnvelope(outcome.stdout).hookSpecificOutput.additionalContext).toContain(
			"model: gpt-5.1-codex-max (xhigh)",
		);
	});

	it("deduplicates a fork session start through the direct pipeline", async () => {
		const root = await tempRoot();
		const store = createDedupeStore({ candidates: [root] });
		await handleCodexHook(userPrompt("gpt-5"), store);

		const outcome = await handleCodexHook(sessionStart("fork", "gpt-5"), store);

		expect(outcome.stdout).toBe("{}");
	});

	it("writes a record that round-trips through the persisted schema", async () => {
		const root = await tempRoot();
		const store = createDedupeStore({ candidates: [root] });
		await handleCodexHook(userPrompt("gpt-5.1-codex"), store);

		const text = await readFile(join(root, "session-1.json"), "utf8");
		const parsed = parseRecord(text);

		expect(parsed.isOk()).toBe(true);
		expect(DedupeRecordSchema.safeParse(JSON.parse(text)).success).toBe(true);
	});
});

describe("committed Codex bundle", () => {
	it("injects on the first invocation through the real process boundary", async () => {
		const root = await tempRoot();

		const result = runModule(join(REPOSITORY_ROOT, CODEX_BUNDLE), {
			stdin: sessionStart("startup", "gpt-5.1-codex"),
			env: { PLUGIN_DATA: root },
			cwd: root,
		});

		expect(result.status).toBe(0);
		expect(result.stderr).toBe("");
		const envelope = parseCodexEnvelope(result.stdout);
		expect(envelope.hookSpecificOutput.hookEventName).toBe("SessionStart");
		expect(envelope.hookSpecificOutput.additionalContext).toContain("model: gpt-5.1-codex");
		expect(await readdir(root)).toEqual(["session-1.json"]);
	});

	it("emits the empty envelope for a repeated turn", async () => {
		const root = await tempRoot();
		const run = (stdin: string) =>
			runModule(join(REPOSITORY_ROOT, CODEX_BUNDLE), { stdin, env: { PLUGIN_DATA: root }, cwd: root });
		run(userPrompt("gpt-5.1-codex"));

		const second = run(userPrompt("gpt-5.1-codex"));

		expect(second.status).toBe(0);
		expect(second.stdout).toBe("{}");
		expect(second.stderr).toBe("");
	});

	it("re-injects after a model switch", async () => {
		const root = await tempRoot();
		const run = (stdin: string) =>
			runModule(join(REPOSITORY_ROOT, CODEX_BUNDLE), { stdin, env: { PLUGIN_DATA: root }, cwd: root });
		run(userPrompt("gpt-5.1-codex"));

		const switched = run(userPrompt("claude-sonnet-4-5"));

		expect(parseCodexEnvelope(switched.stdout).hookSpecificOutput.additionalContext).toContain(
			"model: claude-sonnet-4-5",
		);
	});

	it("deduplicates a resume session start against a matching record", async () => {
		const root = await tempRoot();
		const run = (stdin: string) =>
			runModule(join(REPOSITORY_ROOT, CODEX_BUNDLE), { stdin, env: { PLUGIN_DATA: root }, cwd: root });
		run(userPrompt("gpt-5.1-codex"));

		const resumed = run(sessionStart("resume", "gpt-5.1-codex"));

		expect(resumed.stdout).toBe("{}");
	});

	it("re-injects a compact session start", async () => {
		const root = await tempRoot();
		const run = (stdin: string) =>
			runModule(join(REPOSITORY_ROOT, CODEX_BUNDLE), { stdin, env: { PLUGIN_DATA: root }, cwd: root });
		run(userPrompt("gpt-5.1-codex"));

		const compacted = run(sessionStart("compact", "gpt-5.1-codex"));

		expect(parseCodexEnvelope(compacted.stdout).hookSpecificOutput.hookEventName).toBe("SessionStart");
	});

	it("emits the empty envelope for malformed stdin", async () => {
		const root = await tempRoot();

		const result = runModule(join(REPOSITORY_ROOT, CODEX_BUNDLE), {
			stdin: "{not json",
			env: { PLUGIN_DATA: root },
			cwd: root,
		});

		expect(result.status).toBe(0);
		expect(result.stdout).toBe("{}");
		expect(result.stderr).toBe("");
	});

	it("emits the empty envelope for an unregistered event", async () => {
		const root = await tempRoot();

		const result = runModule(join(REPOSITORY_ROOT, CODEX_BUNDLE), {
			stdin: stdinFor({ session_id: "session-1", hook_event_name: "PreToolUse", model: "gpt-5" }),
			env: { PLUGIN_DATA: root },
			cwd: root,
		});

		expect(result.stdout).toBe("{}");
		expect(result.stderr).toBe("");
	});

	it("still injects and logs one static diagnostic for an invalid session identifier", async () => {
		const root = await tempRoot();

		const result = runModule(join(REPOSITORY_ROOT, CODEX_BUNDLE), {
			stdin: stdinFor({ session_id: "../../escape", hook_event_name: "UserPromptSubmit", model: "gpt-5" }),
			env: { PLUGIN_DATA: root },
			cwd: root,
		});

		expect(result.status).toBe(0);
		expect(parseCodexEnvelope(result.stdout).hookSpecificOutput.additionalContext).toContain("model: gpt-5");
		expect(result.stderr.trim()).toBe(
			"ai-disclosure hook: session identifier rejected; the injected context was not persisted",
		);
		expect(await readdir(root)).toEqual([]);
	});

	it("runs from a working directory with no installed dependencies", async () => {
		const root = await tempRoot();

		const result = runModule(join(REPOSITORY_ROOT, CODEX_BUNDLE), {
			stdin: userPrompt("gpt-5.1-codex"),
			env: { PLUGIN_DATA: root },
			cwd: root,
		});

		expect(result.status).toBe(0);
		expect(parseCodexEnvelope(result.stdout).hookSpecificOutput.additionalContext.length).toBeGreaterThan(0);
	});

	it("leaves no temporary state file behind", async () => {
		const root = await tempRoot();

		runModule(join(REPOSITORY_ROOT, CODEX_BUNDLE), {
			stdin: userPrompt("gpt-5.1-codex"),
			env: { PLUGIN_DATA: root },
			cwd: root,
		});

		const entries = await readdir(root);
		expect(entries.filter((entry) => entry.endsWith(".tmp"))).toEqual([]);
	});
});
