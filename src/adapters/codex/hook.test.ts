import { err, ResultAsync as NeverthrowResultAsync, ok } from "neverthrow";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
	createStateUnavailableFailure,
	type DedupeFailure,
	type DedupeRecord,
	type DedupeStore,
	type SessionId,
} from "../../core/dedupe.ts";
import type { ResultAsync } from "../../result/result.ts";
import { HookDiagnostic } from "../_pipeline.ts";
import { EMPTY_ENVELOPE, type HookProcessStreams } from "../_process.ts";
import { CodexHookEvent, CodexSessionSource } from "./_input.ts";
import { handleCodexHook, main, renderCodexInjection } from "./hook.ts";

const CodexEnvelopeSchema = z.object({
	hookSpecificOutput: z.object({
		hookEventName: z.enum(CodexHookEvent),
		additionalContext: z.string(),
	}),
});

type CodexEnvelope = z.infer<typeof CodexEnvelopeSchema>;

function parseEnvelope(stdout: string): CodexEnvelope {
	return CodexEnvelopeSchema.parse(JSON.parse(stdout));
}

interface StoreOptions {
	readonly record?: DedupeRecord | null;
	readonly readFailure?: DedupeFailure;
	readonly writeFailure?: DedupeFailure;
	readonly readThrows?: Error;
}

interface StoreDouble {
	readonly store: DedupeStore;
	readonly reads: string[];
	readonly writes: string[];
}

function createStore(options: StoreOptions = {}): StoreDouble {
	const reads: string[] = [];
	const writes: string[] = [];
	const records = new Map<string, DedupeRecord>();
	const store: DedupeStore = {
		read(sessionId: SessionId): ResultAsync<DedupeRecord | null, DedupeFailure> {
			reads.push(sessionId.value);
			if (options.readThrows !== undefined) {
				return new NeverthrowResultAsync(Promise.reject(options.readThrows));
			}
			if (options.readFailure !== undefined) {
				return new NeverthrowResultAsync(Promise.resolve(err(options.readFailure)));
			}
			return new NeverthrowResultAsync(Promise.resolve(ok(records.get(sessionId.value) ?? options.record ?? null)));
		},
		write(sessionId: SessionId, record: DedupeRecord): ResultAsync<void, DedupeFailure> {
			writes.push(`${sessionId.value}:${record.signature}`);
			if (options.writeFailure !== undefined) {
				return new NeverthrowResultAsync(Promise.resolve(err(options.writeFailure)));
			}
			records.set(sessionId.value, record);
			return new NeverthrowResultAsync(Promise.resolve(ok(undefined)));
		},
	};
	return { store, reads, writes };
}

const USER_PROMPT = JSON.stringify({
	session_id: "session-1",
	hook_event_name: CodexHookEvent.UserPromptSubmit,
	model: "gpt-5.1-codex",
});

const SESSION_START = JSON.stringify({
	session_id: "session-1",
	hook_event_name: CodexHookEvent.SessionStart,
	model: "gpt-5.1-codex",
	source: CodexSessionSource.Startup,
});

describe("handleCodexHook", () => {
	it("injects the rendered block on the first invocation", async () => {
		const { store } = createStore();

		const outcome = await handleCodexHook(USER_PROMPT, store);

		expect(outcome.stderr).toEqual([]);
		const envelope = parseEnvelope(outcome.stdout);
		expect(envelope.hookSpecificOutput.hookEventName).toBe(CodexHookEvent.UserPromptSubmit);
		expect(envelope.hookSpecificOutput.additionalContext).toContain("<ai_disclosure_model_context>");
		expect(envelope.hookSpecificOutput.additionalContext).toContain("model: gpt-5.1-codex");
	});

	it("echoes the input event name in the envelope", async () => {
		const { store } = createStore();

		const outcome = await handleCodexHook(SESSION_START, store);

		expect(parseEnvelope(outcome.stdout).hookSpecificOutput.hookEventName).toBe(CodexHookEvent.SessionStart);
	});

	it("emits the empty envelope for a repeated identical turn", async () => {
		const { store, writes } = createStore();
		const first = await handleCodexHook(USER_PROMPT, store);
		const signature = parseEnvelope(first.stdout).hookSpecificOutput.additionalContext;

		const second = await handleCodexHook(USER_PROMPT, store);

		expect(second.stdout).toBe(EMPTY_ENVELOPE);
		expect(second.stderr).toEqual([]);
		expect(writes.length).toBe(1);
		expect(signature.length).toBeGreaterThan(0);
	});

	it("re-injects after a mid-session model change", async () => {
		const { store, writes } = createStore();
		await handleCodexHook(USER_PROMPT, store);

		const outcome = await handleCodexHook(
			JSON.stringify({
				session_id: "session-1",
				hook_event_name: CodexHookEvent.UserPromptSubmit,
				model: "gpt-5.1-codex-mini",
			}),
			store,
		);

		expect(writes.length).toBe(2);
		expect(parseEnvelope(outcome.stdout).hookSpecificOutput.additionalContext).toContain("model: gpt-5.1-codex-mini");
	});

	it("forces re-injection for a startup session start", async () => {
		const record: DedupeRecord = { signature: "recorded" };
		const { store } = createStore({ record });

		const outcome = await handleCodexHook(SESSION_START, store);

		expect(parseEnvelope(outcome.stdout).hookSpecificOutput.additionalContext).toContain("model:");
	});

	it("deduplicates a resume session start against a matching record", async () => {
		const seeded = createStore();
		await handleCodexHook(USER_PROMPT, seeded.store);
		const written = seeded.writes[0] ?? "";
		const signature = written.slice(written.indexOf(":") + 1);
		const { store } = createStore({ record: { signature } });

		const outcome = await handleCodexHook(
			JSON.stringify({
				session_id: "session-1",
				hook_event_name: CodexHookEvent.SessionStart,
				model: "gpt-5.1-codex",
				source: CodexSessionSource.Resume,
			}),
			store,
		);

		expect(outcome.stdout).toBe(EMPTY_ENVELOPE);
	});

	it("emits the empty envelope and no diagnostic for malformed stdin", async () => {
		const { store, reads, writes } = createStore();

		const outcome = await handleCodexHook("{not json", store);

		expect(outcome.stdout).toBe(EMPTY_ENVELOPE);
		expect(outcome.stderr).toEqual([]);
		expect(reads).toEqual([]);
		expect(writes).toEqual([]);
	});

	it("emits the empty envelope and no diagnostic for an unregistered event", async () => {
		const { store, reads } = createStore();

		const outcome = await handleCodexHook(
			JSON.stringify({ session_id: "session-1", hook_event_name: "PreToolUse", model: "gpt-5" }),
			store,
		);

		expect(outcome.stdout).toBe(EMPTY_ENVELOPE);
		expect(outcome.stderr).toEqual([]);
		expect(reads).toEqual([]);
	});

	it("still injects and reports one static diagnostic when the session identifier is rejected", async () => {
		const { store, reads } = createStore();

		const outcome = await handleCodexHook(
			JSON.stringify({
				session_id: "../escape",
				hook_event_name: CodexHookEvent.UserPromptSubmit,
				model: "gpt-5.1-codex",
			}),
			store,
		);

		expect(outcome.stderr).toEqual([HookDiagnostic.SessionIdRejected]);
		expect(parseEnvelope(outcome.stdout).hookSpecificOutput.additionalContext).toContain("model: gpt-5.1-codex");
		expect(reads).toEqual([]);
	});

	it("still injects and reports one static diagnostic when the state read fails", async () => {
		const { store, writes } = createStore({ readFailure: createStateUnavailableFailure("read_state_record") });

		const outcome = await handleCodexHook(USER_PROMPT, store);

		expect(outcome.stderr).toEqual([HookDiagnostic.StateReadFailed]);
		expect(parseEnvelope(outcome.stdout).hookSpecificOutput.additionalContext).toContain("model:");
		expect(writes).toEqual([]);
	});

	it("still injects and reports one static diagnostic when the state write fails", async () => {
		const { store } = createStore({ writeFailure: createStateUnavailableFailure("write_state_record") });

		const outcome = await handleCodexHook(USER_PROMPT, store);

		expect(outcome.stderr).toEqual([HookDiagnostic.StateWriteFailed]);
		expect(parseEnvelope(outcome.stdout).hookSpecificOutput.additionalContext).toContain("model:");
	});

	it("propagates an unknown store exception to the process boundary", async () => {
		const original = new Error("unexpected store defect");
		const { store } = createStore({ readThrows: original });

		await expect(handleCodexHook(USER_PROMPT, store)).rejects.toBe(original);
	});
});

describe("renderCodexInjection", () => {
	it("renders the hookSpecificOutput envelope", () => {
		const stdout = renderCodexInjection(CodexHookEvent.SessionStart, "block");
		const envelope = parseEnvelope(stdout);

		expect(envelope.hookSpecificOutput.hookEventName).toBe(CodexHookEvent.SessionStart);
		expect(envelope.hookSpecificOutput.additionalContext).toBe("block");
	});

	it("renders a deterministic envelope for the same input", () => {
		expect(renderCodexInjection(CodexHookEvent.UserPromptSubmit, "block")).toBe(
			renderCodexInjection(CodexHookEvent.UserPromptSubmit, "block"),
		);
	});
});

interface RecordedStreams {
	readonly streams: HookProcessStreams;
	readonly stdout: string[];
	readonly stderr: string[];
	readonly exitCodes: number[];
}

function createStreams(stdin: string): RecordedStreams {
	const stdout: string[] = [];
	const stderr: string[] = [];
	const exitCodes: number[] = [];
	return {
		stdout,
		stderr,
		exitCodes,
		streams: {
			readStdin: () => Promise.resolve(stdin),
			writeStdout: (text) => {
				stdout.push(text);
			},
			writeStderr: (text) => {
				stderr.push(text);
			},
			setExitCode: (code) => {
				exitCodes.push(code);
			},
		},
	};
}

describe("main", () => {
	it("wires stdin through the pipeline and writes the envelope", async () => {
		const { store } = createStore();
		const recorded = createStreams(USER_PROMPT);

		await main(store, recorded.streams);

		expect(parseEnvelope(recorded.stdout.join("")).hookSpecificOutput.hookEventName).toBe(
			CodexHookEvent.UserPromptSubmit,
		);
		expect(recorded.exitCodes).toEqual([0]);
	});

	it("writes the empty envelope for a deduplicated turn", async () => {
		const { store } = createStore();
		await main(store, createStreams(USER_PROMPT).streams);
		const recorded = createStreams(USER_PROMPT);

		await main(store, recorded.streams);

		expect(recorded.stdout).toEqual([EMPTY_ENVELOPE]);
	});
});
