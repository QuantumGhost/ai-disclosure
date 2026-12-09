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
import { AntigravityHookEvent } from "./_input.ts";
import { type AntigravityStoreFactory, handleAntigravityHook, main, renderAntigravityInjection } from "./hook.ts";

const AntigravityEnvelopeSchema = z.object({
	injectSteps: z.array(z.object({ systemMessage: z.object({ systemMessage: z.string() }) })),
});

type AntigravityEnvelope = z.infer<typeof AntigravityEnvelopeSchema>;

function parseEnvelope(stdout: string): AntigravityEnvelope {
	return AntigravityEnvelopeSchema.parse(JSON.parse(stdout));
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
	readonly factoryPaths: (string | undefined)[];
}

function createStoreDouble(options: StoreOptions = {}): StoreDouble {
	const reads: string[] = [];
	const writes: string[] = [];
	const factoryPaths: (string | undefined)[] = [];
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
	return {
		store,
		reads,
		writes,
		factoryPaths,
	};
}

function createFactory(double: StoreDouble): AntigravityStoreFactory {
	return (artifactDirectoryPath) => {
		double.factoryPaths.push(artifactDirectoryPath);
		return double.store;
	};
}

function preInvocation(overrides: Record<string, string | number | boolean> = {}): string {
	return JSON.stringify({
		conversationId: "conversation-1",
		hookEventName: AntigravityHookEvent.PreInvocation,
		modelName: "Gemini 3 Pro (high)",
		invocationNum: 0,
		...overrides,
	});
}

const SESSION_START = JSON.stringify({
	conversationId: "conversation-1",
	hookEventName: AntigravityHookEvent.SessionStart,
	modelName: "Gemini 3 Pro (high)",
	artifactDirectoryPath: "/tmp/artifact",
});

describe("handleAntigravityHook", () => {
	it("injects the rendered block on the first invocation of a turn", async () => {
		const double = createStoreDouble();

		const outcome = await handleAntigravityHook(preInvocation(), createFactory(double));

		expect(outcome.stderr).toEqual([]);
		const envelope = parseEnvelope(outcome.stdout);
		expect(envelope.injectSteps.length).toBe(1);
		expect(envelope.injectSteps[0]?.systemMessage.systemMessage).toContain("model: Gemini 3 Pro (high)");
	});

	it("passes the payload artifact directory to the store factory", async () => {
		const double = createStoreDouble();

		await handleAntigravityHook(
			JSON.stringify({
				conversationId: "conversation-1",
				hookEventName: AntigravityHookEvent.PreInvocation,
				modelName: "Gemini 3 Pro",
				invocationNum: 0,
				artifactDirectoryPath: "/tmp/artifact",
			}),
			createFactory(double),
		);

		expect(double.factoryPaths).toEqual(["/tmp/artifact"]);
	});

	it("treats an omitted invocationNum as the first invocation of the turn", async () => {
		const double = createStoreDouble();

		const outcome = await handleAntigravityHook(
			JSON.stringify({
				conversationId: "conversation-1",
				hookEventName: AntigravityHookEvent.PreInvocation,
				modelName: "Gemini 3 Pro",
			}),
			createFactory(double),
		);

		expect(parseEnvelope(outcome.stdout).injectSteps.length).toBe(1);
	});

	it("emits the empty envelope for a follow-up tool round without touching the store", async () => {
		const double = createStoreDouble();
		let factoryCalls = 0;

		const outcome = await handleAntigravityHook(preInvocation({ invocationNum: 2 }), () => {
			factoryCalls += 1;
			return double.store;
		});

		expect(outcome.stdout).toBe(EMPTY_ENVELOPE);
		expect(outcome.stderr).toEqual([]);
		expect(factoryCalls).toBe(0);
		expect(double.reads).toEqual([]);
		expect(double.writes).toEqual([]);
	});

	it("emits the empty envelope for a repeated pre-invocation signature", async () => {
		const seeded = createStoreDouble();
		await handleAntigravityHook(preInvocation(), createFactory(seeded));
		const written = seeded.writes[0] ?? "";
		const signature = written.slice(written.indexOf(":") + 1);
		const double = createStoreDouble({ record: { signature } });

		const outcome = await handleAntigravityHook(preInvocation(), createFactory(double));

		expect(outcome.stdout).toBe(EMPTY_ENVELOPE);
		expect(double.writes).toEqual([]);
	});

	it("re-injects when the next user turn switches models", async () => {
		const double = createStoreDouble();
		await handleAntigravityHook(preInvocation(), createFactory(double));

		const outcome = await handleAntigravityHook(
			preInvocation({ modelName: "Claude Sonnet 4.5" }),
			createFactory(double),
		);

		expect(parseEnvelope(outcome.stdout).injectSteps[0]?.systemMessage.systemMessage).toContain(
			"model: Claude Sonnet 4.5",
		);
	});

	it("always injects on SessionStart regardless of a matching record", async () => {
		const double = createStoreDouble({ record: { signature: "recorded" } });

		const outcome = await handleAntigravityHook(SESSION_START, createFactory(double));

		expect(parseEnvelope(outcome.stdout).injectSteps.length).toBe(1);
	});

	it("injects the unavailable battle-mode block and later re-injects a single model", async () => {
		const double = createStoreDouble();
		const battle = await handleAntigravityHook(preInvocation({ isBattleMode: true }), createFactory(double));

		expect(parseEnvelope(battle.stdout).injectSteps[0]?.systemMessage.systemMessage).toContain("model: unavailable");
		expect(parseEnvelope(battle.stdout).injectSteps[0]?.systemMessage.systemMessage).toContain("reason: battle_mode");

		const single = await handleAntigravityHook(preInvocation({ isBattleMode: false }), createFactory(double));

		expect(parseEnvelope(single.stdout).injectSteps[0]?.systemMessage.systemMessage).toContain("model:");
	});

	it("emits the empty envelope and no diagnostic for malformed stdin", async () => {
		const double = createStoreDouble();

		const outcome = await handleAntigravityHook("{not json", createFactory(double));

		expect(outcome.stdout).toBe(EMPTY_ENVELOPE);
		expect(outcome.stderr).toEqual([]);
		expect(double.reads).toEqual([]);
	});

	it("still injects and reports one static diagnostic when the conversation identifier is rejected", async () => {
		const double = createStoreDouble();

		const outcome = await handleAntigravityHook(preInvocation({ conversationId: "../escape" }), createFactory(double));

		expect(outcome.stderr).toEqual([HookDiagnostic.SessionIdRejected]);
		expect(parseEnvelope(outcome.stdout).injectSteps[0]?.systemMessage.systemMessage).toContain("model:");
	});

	it("still injects and reports one static diagnostic when the state read fails", async () => {
		const double = createStoreDouble({ readFailure: createStateUnavailableFailure("read_state_record") });

		const outcome = await handleAntigravityHook(preInvocation(), createFactory(double));

		expect(outcome.stderr).toEqual([HookDiagnostic.StateReadFailed]);
		expect(parseEnvelope(outcome.stdout).injectSteps.length).toBe(1);
		expect(double.writes).toEqual([]);
	});

	it("still injects and reports one static diagnostic when the state write fails", async () => {
		const double = createStoreDouble({ writeFailure: createStateUnavailableFailure("write_state_record") });

		const outcome = await handleAntigravityHook(preInvocation(), createFactory(double));

		expect(outcome.stderr).toEqual([HookDiagnostic.StateWriteFailed]);
		expect(parseEnvelope(outcome.stdout).injectSteps.length).toBe(1);
	});

	it("propagates an unknown store exception to the process boundary", async () => {
		const original = new Error("unexpected store defect");
		const double = createStoreDouble({ readThrows: original });

		await expect(handleAntigravityHook(preInvocation(), createFactory(double))).rejects.toBe(original);
	});
});

describe("renderAntigravityInjection", () => {
	it("renders one injectStep carrying the system message", () => {
		const stdout = renderAntigravityInjection("block");

		expect(parseEnvelope(stdout)).toEqual({ injectSteps: [{ systemMessage: { systemMessage: "block" } }] });
	});

	it("renders a deterministic envelope for the same input", () => {
		expect(renderAntigravityInjection("block")).toBe(renderAntigravityInjection("block"));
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
		const double = createStoreDouble();
		const recorded = createStreams(preInvocation());

		await main(createFactory(double), recorded.streams);

		expect(parseEnvelope(recorded.stdout.join("")).injectSteps.length).toBe(1);
		expect(recorded.stderr).toEqual([]);
		expect(recorded.exitCodes).toEqual([0]);
	});

	it("writes the empty envelope for a follow-up tool round", async () => {
		const double = createStoreDouble();
		const recorded = createStreams(preInvocation({ invocationNum: 2 }));

		await main(createFactory(double), recorded.streams);

		expect(recorded.stdout).toEqual([EMPTY_ENVELOPE]);
	});
});
