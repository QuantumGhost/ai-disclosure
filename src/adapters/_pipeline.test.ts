import { err, ResultAsync as NeverthrowResultAsync, ok } from "neverthrow";
import { describe, expect, it } from "vitest";

import {
	createStateUnavailableFailure,
	type DedupeFailure,
	type DedupeRecord,
	type DedupeStore,
	parseSessionId,
	type SessionId,
} from "../core/dedupe.ts";
import { type ModelContext, ModelContextState, UnknownReasoningReason } from "../core/model_context.ts";
import type { ResultAsync } from "../result/result.ts";
import { decideInjection, HookDecision, HookDiagnostic, type HookPipelineInput } from "./_pipeline.ts";

const CONTEXT: ModelContext = {
	state: ModelContextState.UnknownReasoning,
	model: "gpt-5",
	reasoningLevel: null,
	reason: UnknownReasoningReason.NotReported,
};

interface StoreCallLog {
	readonly reads: string[];
	readonly writes: string[];
}

interface StoreOptions {
	readonly record?: DedupeRecord | null;
	readonly readFailure?: DedupeFailure;
	readonly writeFailure?: DedupeFailure;
}

function createStore(options: StoreOptions = {}): { store: DedupeStore; log: StoreCallLog } {
	const log: StoreCallLog = { reads: [], writes: [] };
	const store: DedupeStore = {
		read(sessionId: SessionId): ResultAsync<DedupeRecord | null, DedupeFailure> {
			log.reads.push(sessionId.value);
			if (options.readFailure !== undefined) {
				return new NeverthrowResultAsync(Promise.resolve(err(options.readFailure)));
			}
			return new NeverthrowResultAsync(Promise.resolve(ok(options.record ?? null)));
		},
		write(sessionId: SessionId, record: DedupeRecord): ResultAsync<void, DedupeFailure> {
			log.writes.push(`${sessionId.value}:${record.signature}`);
			if (options.writeFailure !== undefined) {
				return new NeverthrowResultAsync(Promise.resolve(err(options.writeFailure)));
			}
			return new NeverthrowResultAsync(Promise.resolve(ok(undefined)));
		},
	};
	return { store, log };
}

function validSessionId(value = "session-1"): HookPipelineInput {
	const parsed = parseSessionId(value);
	if (parsed.isErr()) {
		throw new Error("fixture session identifier must be valid");
	}
	return { sessionId: parsed, context: CONTEXT, freshSession: false };
}

describe("decideInjection", () => {
	it("injects and writes the signature when no record exists", async () => {
		const { store, log } = createStore();

		const outcome = await decideInjection(validSessionId(), store);

		expect(outcome.decision).toBe(HookDecision.Inject);
		expect(outcome.diagnostics).toEqual([]);
		expect(log.reads).toEqual(["session-1"]);
		expect(log.writes.length).toBe(1);
	});

	it("skips an identical recorded signature without writing", async () => {
		const { store, log } = createStore({ record: null });
		const first = await decideInjection(validSessionId(), store);
		const signature = log.writes[0]?.split(":")[1] ?? "";
		const second = createStore({ record: { signature } });

		const outcome = await decideInjection(validSessionId(), second.store);

		expect(first.decision).toBe(HookDecision.Inject);
		expect(outcome.decision).toBe(HookDecision.Skip);
		expect(outcome.diagnostics).toEqual([]);
		expect(second.log.writes).toEqual([]);
	});

	it("injects when the harness signals a fresh session", async () => {
		const signature = "existing-signature";
		const { store } = createStore({ record: { signature } });

		const outcome = await decideInjection(
			{ sessionId: validSessionId().sessionId, context: CONTEXT, freshSession: true },
			store,
		);

		expect(outcome.decision).toBe(HookDecision.Inject);
	});

	it("injects and reports one static diagnostic when the session identifier was rejected", async () => {
		const { store, log } = createStore();

		const outcome = await decideInjection(
			{ sessionId: parseSessionId("../escape"), context: CONTEXT, freshSession: false },
			store,
		);

		expect(outcome.decision).toBe(HookDecision.Inject);
		expect(outcome.diagnostics).toEqual([HookDiagnostic.SessionIdRejected]);
		expect(log.reads).toEqual([]);
		expect(log.writes).toEqual([]);
	});

	it("still injects and reports one diagnostic without persisting when the state read fails", async () => {
		const { store, log } = createStore({ readFailure: createStateUnavailableFailure("read_state_record") });

		const outcome = await decideInjection(validSessionId(), store);

		expect(outcome.decision).toBe(HookDecision.Inject);
		expect(outcome.diagnostics).toEqual([HookDiagnostic.StateReadFailed]);
		expect(log.reads).toEqual(["session-1"]);
		expect(log.writes).toEqual([]);
	});

	it("never reports both state diagnostics for one invocation", async () => {
		const { store, log } = createStore({
			readFailure: createStateUnavailableFailure("read_state_record"),
			writeFailure: createStateUnavailableFailure("write_state_record"),
		});

		const outcome = await decideInjection(validSessionId(), store);

		expect(outcome.diagnostics).toEqual([HookDiagnostic.StateReadFailed]);
		expect(log.writes).toEqual([]);
	});

	it("still injects and reports a diagnostic when the state write fails", async () => {
		const { store } = createStore({ writeFailure: createStateUnavailableFailure("write_state_record") });

		const outcome = await decideInjection(validSessionId(), store);

		expect(outcome.decision).toBe(HookDecision.Inject);
		expect(outcome.diagnostics).toEqual([HookDiagnostic.StateWriteFailed]);
	});
});

describe("HookDiagnostic", () => {
	it("declares one fixed line per condition", () => {
		expect(Object.values(HookDiagnostic)).toHaveLength(3);
	});

	it("carries no external input and no payload value", () => {
		for (const line of Object.values(HookDiagnostic)) {
			expect(line.startsWith("ai-disclosure hook: ")).toBe(true);
			expect(line).not.toContain("${");
			expect(line).not.toContain("session-1");
		}
	});

	it("declares the two hook decisions", () => {
		expect(Object.values(HookDecision)).toEqual(["inject", "skip"]);
	});
});
