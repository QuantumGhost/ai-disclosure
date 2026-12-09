import { ResultAsync as NeverthrowResultAsync, ok } from "neverthrow";
import { describe, expect, it, vi } from "vitest";

import type { ResultAsync } from "../result/result.ts";
import {
	computeSignature,
	createStateUnavailableFailure,
	type DedupeFailure,
	DedupeIssue,
	type DedupeRecord,
	DedupeRecordSchema,
	type DedupeStore,
	encodeRecord,
	parseRecord,
	parseSessionId,
	SessionId,
	shouldInject,
} from "./dedupe.ts";
import { type ModelContext, ModelContextState, UnavailableReason, UnknownReasoningReason } from "./model_context.ts";

const KNOWN_CONTEXT: ModelContext = {
	state: ModelContextState.Known,
	model: "gpt-5",
	reasoningLevel: "high",
};

const UNKNOWN_REASONING_CONTEXT: ModelContext = {
	state: ModelContextState.UnknownReasoning,
	model: "gpt-5",
	reasoningLevel: null,
	reason: UnknownReasoningReason.NotReported,
};

const UNAVAILABLE_CONTEXT: ModelContext = {
	state: ModelContextState.Unavailable,
	model: null,
	reasoningLevel: null,
	reason: UnavailableReason.BattleMode,
};

interface MemoryStoreState {
	readonly records: Map<string, DedupeRecord>;
	readonly reads: string[];
	readonly writes: string[];
}

function createMemoryStore(): { store: DedupeStore; state: MemoryStoreState } {
	const state: MemoryStoreState = { records: new Map(), reads: [], writes: [] };
	const store: DedupeStore = {
		read(sessionId: SessionId): ResultAsync<DedupeRecord | null, DedupeFailure> {
			state.reads.push(sessionId.value);
			return new NeverthrowResultAsync(Promise.resolve(ok(state.records.get(sessionId.value) ?? null)));
		},
		write(sessionId: SessionId, record: DedupeRecord): ResultAsync<void, DedupeFailure> {
			state.writes.push(sessionId.value);
			state.records.set(sessionId.value, record);
			return new NeverthrowResultAsync(Promise.resolve(ok(undefined)));
		},
	};
	return { store, state };
}

interface TurnDecision {
	readonly injected: boolean;
	readonly signature: string;
}

async function runTurn(
	store: DedupeStore,
	sessionIdText: string,
	context: ModelContext,
	freshSession = false,
): Promise<TurnDecision> {
	const parsed = parseSessionId(sessionIdText);
	if (parsed.isErr()) {
		throw new Error("fixture session identifier must be valid");
	}
	const recordResult = await store.read(parsed.value);
	if (recordResult.isErr()) {
		throw new Error("fixture store must read successfully");
	}
	const record = recordResult.value;
	const signature = computeSignature(context);
	if (!shouldInject({ record, context, freshSession })) {
		return { injected: false, signature };
	}
	const writeResult = await store.write(parsed.value, { signature });
	if (writeResult.isErr()) {
		throw new Error("fixture store must write successfully");
	}
	return { injected: true, signature };
}

describe("parseSessionId", () => {
	it.each([
		"550e8400-e29b-41d4-a716-446655440000",
		"session-1",
		"conv_1",
		"a",
		"0f0f0f",
		"a.b.c",
		"scope:session-1",
		"A".repeat(128),
	])("accepts the safe identifier %s", (value) => {
		const parsed = parseSessionId(value);

		expect(parsed.isOk()).toBe(true);
		expect(parsed.isOk() ? parsed.value.value : null).toBe(value);
	});

	it.each([
		"",
		" ",
		" session-1",
		"session-1 ",
		"./session-1",
		".hidden",
		"..",
		"../session",
		"session/child",
		"session\\child",
		"/tmp/session",
		"a\nb",
		"a\tb",
		"a b",
		"bad\u0000id",
		"..%2f",
		"A".repeat(129),
	])("rejects the unsafe identifier %j", (value) => {
		expect(parseSessionId(value).isErr()).toBe(true);
	});

	it.each([42, null, undefined, true, ["session-1"], { value: "session-1" }])(
		"rejects the non-string value %j",
		(value) => {
			expect(parseSessionId(value).isErr()).toBe(true);
		},
	);

	it("carries the invalid_session_id discriminator", () => {
		const parsed = parseSessionId("../escape");

		expect(parsed.isErr() ? parsed.error.dedupeIssue : null).toBe(DedupeIssue.InvalidSessionId);
	});

	it("carries a static context label without the rejected value", () => {
		const parsed = parseSessionId("../../secret-session");

		expect(parsed.isErr()).toBe(true);
		if (parsed.isErr()) {
			expect(parsed.error.context.length).toBe(1);
			expect(parsed.error.context.join(" ")).not.toContain("secret-session");
		}
	});

	it("exposes the validated text through the value getter", () => {
		const parsed = parseSessionId("session-1");

		expect(parsed.isOk() ? parsed.value.value : null).toBe("session-1");
	});

	it("is the module-level entry for SessionId.parse", () => {
		expect(parseSessionId("session-1").isOk()).toBe(SessionId.parse("session-1").isOk());
	});
});

describe("computeSignature", () => {
	it("is stable for the same context", () => {
		expect(computeSignature(KNOWN_CONTEXT)).toBe(computeSignature(KNOWN_CONTEXT));
	});

	it("differs when the model changes", () => {
		expect(computeSignature(KNOWN_CONTEXT)).not.toBe(computeSignature({ ...KNOWN_CONTEXT, model: "gpt-5-mini" }));
	});

	it("differs when the reasoning level changes", () => {
		expect(computeSignature(KNOWN_CONTEXT)).not.toBe(computeSignature({ ...KNOWN_CONTEXT, reasoningLevel: "low" }));
	});

	it("differs when the state changes", () => {
		expect(computeSignature(KNOWN_CONTEXT)).not.toBe(computeSignature(UNKNOWN_REASONING_CONTEXT));
	});

	it("differs when only the unavailable reason changes", () => {
		expect(computeSignature(UNAVAILABLE_CONTEXT)).not.toBe(
			computeSignature({ ...UNAVAILABLE_CONTEXT, reason: UnavailableReason.Auto }),
		);
	});

	it("does not collide when a model value contains the encoding separator", () => {
		expect(computeSignature({ ...KNOWN_CONTEXT, model: 'a","high' })).not.toBe(
			computeSignature({ ...KNOWN_CONTEXT, model: "a" }),
		);
	});

	it("encodes a fixed set of positions as JSON", () => {
		const encoded = computeSignature(KNOWN_CONTEXT);

		expect(encoded.startsWith("[")).toBe(true);
		expect(encoded.endsWith("]")).toBe(true);
		expect(encoded).toContain("known");
	});
});

describe("shouldInject", () => {
	it("injects when no record exists", () => {
		expect(shouldInject({ record: null, context: KNOWN_CONTEXT, freshSession: false })).toBe(true);
	});

	it("skips when the recorded signature matches", () => {
		const record: DedupeRecord = { signature: computeSignature(KNOWN_CONTEXT) };

		expect(shouldInject({ record, context: KNOWN_CONTEXT, freshSession: false })).toBe(false);
	});

	it("injects when the model changes", () => {
		const record: DedupeRecord = { signature: computeSignature(KNOWN_CONTEXT) };

		expect(shouldInject({ record, context: { ...KNOWN_CONTEXT, model: "gpt-5-mini" }, freshSession: false })).toBe(
			true,
		);
	});

	it("injects when the reasoning level changes", () => {
		const record: DedupeRecord = { signature: computeSignature(KNOWN_CONTEXT) };

		expect(shouldInject({ record, context: { ...KNOWN_CONTEXT, reasoningLevel: "low" }, freshSession: false })).toBe(
			true,
		);
	});

	it("injects for a fresh session even when the signature matches", () => {
		const record: DedupeRecord = { signature: computeSignature(KNOWN_CONTEXT) };

		expect(shouldInject({ record, context: KNOWN_CONTEXT, freshSession: true })).toBe(true);
	});
});

describe("DedupeRecordSchema and encodeRecord", () => {
	it("round-trips a valid record", () => {
		const record: DedupeRecord = { signature: "abc" };

		const parsed = parseRecord(encodeRecord(record));

		expect(parsed.isOk() ? parsed.value : null).toEqual(record);
	});

	it("encodes exactly the record schema's JSON text", () => {
		expect(encodeRecord({ signature: "abc" })).toBe('{"signature":"abc"}');
	});

	it("rejects a record with an empty signature", () => {
		expect(DedupeRecordSchema.safeParse({ signature: "" }).success).toBe(false);
	});

	it("rejects a record without a signature", () => {
		expect(DedupeRecordSchema.safeParse({}).success).toBe(false);
	});

	it("drops unrelated persisted fields", () => {
		const parsed = DedupeRecordSchema.safeParse({ signature: "abc", extra: "value" });

		expect(parsed.success).toBe(true);
		expect(parsed.success ? parsed.data : null).toEqual({ signature: "abc" });
	});
});

describe("parseRecord", () => {
	it("parses valid record text", () => {
		const parsed = parseRecord('{"signature":"abc"}');

		expect(parsed.isOk() ? parsed.value.signature : null).toBe("abc");
	});

	it("returns the invalid_record failure for corrupt JSON", () => {
		const parsed = parseRecord("{not json");

		expect(parsed.isErr() ? parsed.error.dedupeIssue : null).toBe(DedupeIssue.InvalidRecord);
	});

	it("returns the invalid_record failure for a schema violation", () => {
		const parsed = parseRecord('{"signature":""}');

		expect(parsed.isErr()).toBe(true);
	});

	it("returns the invalid_record failure for a non-object record", () => {
		expect(parseRecord("42").isErr()).toBe(true);
		expect(parseRecord("null").isErr()).toBe(true);
	});

	it("uses distinct static context labels for decode and validation failures", () => {
		const decodeFailure = parseRecord("{not json");
		const validateFailure = parseRecord('{"signature":1}');

		expect(decodeFailure.isErr() ? decodeFailure.error.context : []).toEqual(["decode_record"]);
		expect(validateFailure.isErr() ? validateFailure.error.context : []).toEqual(["validate_record"]);
	});

	it("rethrows a decoding exception that is not a JSON syntax error", () => {
		const spy = vi.spyOn(JSON, "parse").mockImplementation(() => {
			throw new TypeError("unexpected parse defect");
		});
		try {
			expect(() => parseRecord("{}")).toThrow("unexpected parse defect");
		} finally {
			spy.mockRestore();
		}
	});
});

describe("createStateUnavailableFailure", () => {
	it("carries the state_unavailable discriminator and the operation label", () => {
		const failure = createStateUnavailableFailure("resolve_state_directory");

		expect(failure.dedupeIssue).toBe(DedupeIssue.StateUnavailable);
		expect(failure.context).toEqual(["resolve_state_directory"]);
		expect(failure.trace).toBeInstanceOf(Error);
	});
});

describe("in-memory DedupeStore orchestration", () => {
	it("injects on the first turn and persists the signature", async () => {
		const { store, state } = createMemoryStore();

		const decision = await runTurn(store, "session-1", KNOWN_CONTEXT);

		expect(decision.injected).toBe(true);
		expect(state.records.get("session-1")).toEqual({ signature: decision.signature });
	});

	it("skips an identical second turn without writing", async () => {
		const { store, state } = createMemoryStore();
		await runTurn(store, "session-1", KNOWN_CONTEXT);

		const decision = await runTurn(store, "session-1", KNOWN_CONTEXT);

		expect(decision.injected).toBe(false);
		expect(state.writes).toEqual(["session-1"]);
	});

	it("re-injects after a mid-session model change", async () => {
		const { store, state } = createMemoryStore();
		await runTurn(store, "session-1", KNOWN_CONTEXT);

		const decision = await runTurn(store, "session-1", { ...KNOWN_CONTEXT, model: "gpt-5-mini" });

		expect(decision.injected).toBe(true);
		expect(state.records.get("session-1")?.signature).toBe(computeSignature({ ...KNOWN_CONTEXT, model: "gpt-5-mini" }));
	});

	it("re-injects for a fresh session with the same signature", async () => {
		const { store } = createMemoryStore();
		await runTurn(store, "session-1", KNOWN_CONTEXT);

		const decision = await runTurn(store, "session-1", KNOWN_CONTEXT, true);

		expect(decision.injected).toBe(true);
	});

	it("keeps sessions isolated", async () => {
		const { store, state } = createMemoryStore();
		await runTurn(store, "session-1", KNOWN_CONTEXT);

		const decision = await runTurn(store, "session-2", KNOWN_CONTEXT);

		expect(decision.injected).toBe(true);
		expect(state.writes).toEqual(["session-1", "session-2"]);
	});

	it("re-injects when a state transition changes the signature", async () => {
		const { store } = createMemoryStore();
		await runTurn(store, "session-1", KNOWN_CONTEXT);

		const decision = await runTurn(store, "session-1", UNKNOWN_REASONING_CONTEXT);

		expect(decision.injected).toBe(true);
	});
});
