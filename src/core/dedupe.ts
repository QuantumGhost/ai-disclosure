import { err, ok } from "neverthrow";
import * as z from "zod/mini";

import { createErrorContext, type ErrorContext, type Result, type ResultAsync } from "../result/result.ts";
import { type ModelContext, ModelContextState } from "./model_context.ts";

/**
 * The closed set of dedupe failures.
 *
 * Every variant is owned by this module because this module owns session-identifier validation, record encoding, and
 * the store port contract.
 */
export enum DedupeIssue {
	InvalidSessionId = "invalid_session_id",
	InvalidRecord = "invalid_record",
	StateUnavailable = "state_unavailable",
}

type InvalidSessionIdFailure = ErrorContext & {
	readonly dedupeIssue: DedupeIssue.InvalidSessionId;
};

type InvalidRecordFailure = ErrorContext & {
	readonly dedupeIssue: DedupeIssue.InvalidRecord;
};

type StateUnavailableFailure = ErrorContext & {
	readonly dedupeIssue: DedupeIssue.StateUnavailable;
};

export type DedupeFailure = InvalidSessionIdFailure | InvalidRecordFailure | StateUnavailableFailure;

/** The version of the injected block. Bumping it invalidates every stored signature. */
const INJECTION_VERSION = 1;

const SESSION_ID_MAX_LENGTH = 128;

const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

const TRAVERSAL_SEGMENT = "..";

const SessionIdValueSchema = z.string();

/**
 * The serialized dedupe record: the signature of the last injected context for one session.
 */
export const DedupeRecordSchema = z.object({
	signature: z.string().check(z.minLength(1)),
});

export type DedupeRecord = z.infer<typeof DedupeRecordSchema>;

function createSessionIdFailure(operation: string): InvalidSessionIdFailure {
	return {
		...createErrorContext(new Error("session identifier failed validation"), [operation]),
		dedupeIssue: DedupeIssue.InvalidSessionId,
	};
}

function createRecordFailure(operation: string): InvalidRecordFailure {
	return {
		...createErrorContext(new Error("dedupe record failed validation"), [operation]),
		dedupeIssue: DedupeIssue.InvalidRecord,
	};
}

/**
 * Creates the typed failure an adapter reports when its store cannot be used.
 */
export function createStateUnavailableFailure(operation: string): StateUnavailableFailure {
	return {
		...createErrorContext(new Error("dedupe state is unavailable"), [operation]),
		dedupeIssue: DedupeIssue.StateUnavailable,
	};
}

function sessionIdWithinRules(value: string): boolean {
	if (value.length === 0 || value.length > SESSION_ID_MAX_LENGTH) {
		return false;
	}
	if (!SESSION_ID_PATTERN.test(value)) {
		return false;
	}
	return !value.includes(TRAVERSAL_SEGMENT);
}

/**
 * A validated session identifier.
 *
 * The constructor is private, so every instance in the repository comes from `SessionId.parse` and a store may use
 * the value directly as one file name component.
 */
export class SessionId {
	readonly #value: string;

	private constructor(value: string) {
		this.#value = value;
	}

	/**
	 * Parses a session identifier supplied by a harness.
	 *
	 * The accept set is deliberately narrow: one bounded run of letters, digits, `.`, `_`, `:` and `-` that starts
	 * with a letter or digit. Empty values, whitespace, control characters, path separators, leading dots, and `..`
	 * segments are rejected so the value can never address a path outside the store directory.
	 */
	static parse(raw: unknown): Result<SessionId, InvalidSessionIdFailure> {
		const parsed = SessionIdValueSchema.safeParse(raw);
		if (!parsed.success) {
			return err(createSessionIdFailure("parse_session_id"));
		}
		if (!sessionIdWithinRules(parsed.data)) {
			return err(createSessionIdFailure("validate_session_id"));
		}
		return ok(new SessionId(parsed.data));
	}

	/** The validated identifier text. */
	get value(): string {
		return this.#value;
	}
}

/**
 * Parses one session identifier; the module-level entry the adapters use.
 */
export const parseSessionId = SessionId.parse;

/**
 * Computes the signature that identifies one injected context.
 *
 * The encoding is a JSON array with fixed positions, so a model value containing a separator cannot collide with
 * another context, and identical contexts always produce identical signatures.
 */
export function computeSignature(context: ModelContext): string {
	const reason = context.state === ModelContextState.Unavailable ? context.reason : null;
	return JSON.stringify([INJECTION_VERSION, context.state, context.model, context.reasoningLevel, reason]);
}

interface InjectionDecisionInput {
	readonly record: DedupeRecord | null;
	readonly context: ModelContext;
	readonly freshSession: boolean;
}

/**
 * Decides whether one invocation must inject the block.
 *
 * Injection happens when nothing was recorded, when the harness signals a fresh session, or when the reported context
 * differs from the recorded signature. Everything else stays silent.
 */
export function shouldInject(input: InjectionDecisionInput): boolean {
	if (input.freshSession || input.record === null) {
		return true;
	}
	return input.record.signature !== computeSignature(input.context);
}

/**
 * Encodes a record as the exact JSON text the store persists.
 */
export function encodeRecord(record: DedupeRecord): string {
	return JSON.stringify(DedupeRecordSchema.parse(record));
}

/**
 * Parses persisted record text.
 *
 * A record that is not valid JSON, or that fails the record schema, returns the typed invalid-record failure. The
 * caller treats that failure as "no record" so a corrupt file never suppresses injection. Only a JSON syntax error
 * is an expected decoding failure; every other exception is a defect and keeps travelling unchanged.
 */
export function parseRecord(text: string): Result<DedupeRecord, InvalidRecordFailure> {
	try {
		const parsed = DedupeRecordSchema.safeParse(JSON.parse(text));
		if (!parsed.success) {
			return err(createRecordFailure("validate_record"));
		}
		return ok(parsed.data);
	} catch (error) {
		if (error instanceof SyntaxError) {
			return err(createRecordFailure("decode_record"));
		}
		throw error;
	}
}

/**
 * The port the core defines for per-session dedupe state.
 *
 * The core never implements it and never resolves a path; the adapter tree supplies the implementation.
 */
export interface DedupeStore {
	read(sessionId: SessionId): ResultAsync<DedupeRecord | null, DedupeFailure>;
	write(sessionId: SessionId, record: DedupeRecord): ResultAsync<void, DedupeFailure>;
}
