import { err, ok } from "neverthrow";
import * as z from "zod/mini";

import { type DedupeFailure, parseSessionId, type SessionId } from "../../core/dedupe.ts";
import { type ModelContext, normalizeModelContext } from "../../core/model_context.ts";
import { createErrorContext, type ErrorContext, type Result } from "../../result/result.ts";

/**
 * The Antigravity hook events this adapter registers.
 */
export enum AntigravityHookEvent {
	SessionStart = "SessionStart",
	PreInvocation = "PreInvocation",
}

const FIRST_INVOCATION_OF_TURN = 0;

/**
 * The payload fields Antigravity omits or nulls.
 *
 * Protojson omits default scalar values and emits `null` for a message field it has no value for, so `modelName` and
 * `artifactDirectoryPath` are nullish: an explicit `null` model normalizes to the missing-model context instead of
 * rejecting the whole payload and losing the conversation identifier.
 */
const AntigravitySessionStartPayloadSchema = z.object({
	conversationId: z.string(),
	hookEventName: z.literal(AntigravityHookEvent.SessionStart),
	modelName: z.nullish(z.string()),
	artifactDirectoryPath: z.nullish(z.string()),
});

const AntigravityPreInvocationPayloadSchema = z.object({
	conversationId: z.string(),
	hookEventName: z.literal(AntigravityHookEvent.PreInvocation),
	modelName: z.nullish(z.string()),
	isBattleMode: z.prefault(z.boolean(), false),
	invocationNum: z.prefault(z.int().check(z.nonnegative()), FIRST_INVOCATION_OF_TURN),
	artifactDirectoryPath: z.nullish(z.string()),
});

/**
 * The boundary schema for every registered Antigravity payload.
 *
 * Antigravity serializes hook payloads as protojson, which omits default scalar values, so `invocationNum` and
 * `isBattleMode` are optional and take their protocol defaults. `SessionStart` carries neither `source` nor
 * `invocationNum` and is accepted as-is.
 */
export const AntigravityHookPayloadSchema = z.discriminatedUnion("hookEventName", [
	AntigravitySessionStartPayloadSchema,
	AntigravityPreInvocationPayloadSchema,
]);

type AntigravityHookPayload = z.infer<typeof AntigravityHookPayloadSchema>;

/**
 * The closed set of Antigravity input-boundary failures.
 */
export enum AntigravityInputIssue {
	MalformedPayload = "malformed_antigravity_payload",
}

type AntigravityInputFailure = ErrorContext & {
	readonly antigravityInputIssue: AntigravityInputIssue.MalformedPayload;
};

function createAntigravityInputFailure(operation: string): AntigravityInputFailure {
	return {
		...createErrorContext(new Error("antigravity hook payload failed validation"), [operation]),
		antigravityInputIssue: AntigravityInputIssue.MalformedPayload,
	};
}

/**
 * The parsed invocation the pipeline consumes.
 */
export interface AntigravityHookInput {
	readonly event: AntigravityHookEvent;
	readonly invocationNum: number;
	readonly sessionId: Result<SessionId, DedupeFailure>;
	readonly modelContext: ModelContext;
	readonly freshSession: boolean;
	readonly artifactDirectoryPath: string | undefined;
}

/**
 * Reports whether this payload is the first invocation of a user turn.
 *
 * `SessionStart` always is, and `PreInvocation` is only for `invocationNum` zero; every follow-up tool round inside a
 * turn must be skipped before any dedupe state is read or written.
 */
export function isFirstInvocationOfTurn(input: AntigravityHookInput): boolean {
	if (input.event === AntigravityHookEvent.SessionStart) {
		return true;
	}
	return input.invocationNum === FIRST_INVOCATION_OF_TURN;
}

type AntigravityPayloadParseResult =
	| { readonly success: true; readonly data: AntigravityHookPayload }
	| { readonly success: false };

function projectAntigravityPayload(
	parsed: AntigravityPayloadParseResult,
): Result<AntigravityHookInput, AntigravityInputFailure> {
	if (!parsed.success) {
		return err(createAntigravityInputFailure("validate_antigravity_payload"));
	}

	const payload = parsed.data;
	const isSessionStart = payload.hookEventName === AntigravityHookEvent.SessionStart;
	const battleMode = isSessionStart ? false : payload.isBattleMode;
	const invocationNum = isSessionStart ? FIRST_INVOCATION_OF_TURN : payload.invocationNum;

	return ok({
		event: payload.hookEventName,
		invocationNum,
		sessionId: parseSessionId(payload.conversationId),
		modelContext: normalizeModelContext({
			model: payload.modelName ?? null,
			reasoningLevel: null,
			battleMode,
		}),
		freshSession: isSessionStart,
		artifactDirectoryPath: payload.artifactDirectoryPath ?? undefined,
	});
}

/**
 * Parses the protojson text Antigravity writes to hook stdin.
 *
 * A JSON decoding failure is one variant of the input-boundary failure, because nothing downstream can be trusted.
 * Every other exception is a defect and keeps travelling to the process edge unchanged.
 */
export function parseAntigravityHookStdin(stdin: string): Result<AntigravityHookInput, AntigravityInputFailure> {
	try {
		return projectAntigravityPayload(AntigravityHookPayloadSchema.safeParse(JSON.parse(stdin)));
	} catch (error) {
		if (error instanceof SyntaxError) {
			return err(createAntigravityInputFailure("decode_antigravity_stdin"));
		}
		throw error;
	}
}
