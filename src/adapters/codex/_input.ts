import { err, ok } from "neverthrow";
import * as z from "zod/mini";

import { type DedupeFailure, parseSessionId, type SessionId } from "../../core/dedupe.ts";
import { type ModelContext, normalizeModelContext } from "../../core/model_context.ts";
import { createErrorContext, type ErrorContext, type Result } from "../../result/result.ts";

/**
 * The Codex hook events this adapter registers.
 */
export enum CodexHookEvent {
	SessionStart = "SessionStart",
	UserPromptSubmit = "UserPromptSubmit",
}

/**
 * Why Codex started a session.
 */
export enum CodexSessionSource {
	Startup = "startup",
	Resume = "resume",
	Clear = "clear",
	Compact = "compact",
	Fork = "fork",
}

/**
 * The sources that make a `SessionStart` a fresh session worth re-injecting regardless of any recorded signature.
 */
const FRESH_SESSION_SOURCES: readonly CodexSessionSource[] = [
	CodexSessionSource.Startup,
	CodexSessionSource.Clear,
	CodexSessionSource.Compact,
];

const CodexSessionSourceSchema = z.enum(CodexSessionSource);

/**
 * The optional Codex payload fields.
 *
 * Codex emits `null` for a field it has no value for, so every optional field is nullish: an explicit `null` model
 * normalizes to the missing-model context instead of rejecting the whole payload and losing the session identifier.
 */
const CodexSessionStartPayloadSchema = z.object({
	session_id: z.string(),
	hook_event_name: z.literal(CodexHookEvent.SessionStart),
	model: z.nullish(z.string()),
	source: z.nullish(CodexSessionSourceSchema),
	transcript_path: z.nullish(z.string()),
});

const CodexUserPromptSubmitPayloadSchema = z.object({
	session_id: z.string(),
	hook_event_name: z.literal(CodexHookEvent.UserPromptSubmit),
	model: z.nullish(z.string()),
});

/**
 * The boundary schema for every registered Codex payload.
 *
 * Unrelated fields are discarded, and A value that is not one of the two registered events fails the schema instead
 * of reaching the pipeline.
 */
export const CodexHookPayloadSchema = z.discriminatedUnion("hook_event_name", [
	CodexSessionStartPayloadSchema,
	CodexUserPromptSubmitPayloadSchema,
]);

type CodexHookPayload = z.infer<typeof CodexHookPayloadSchema>;

/**
 * The closed set of Codex input-boundary failures.
 */
export enum CodexInputIssue {
	MalformedPayload = "malformed_codex_payload",
}

type CodexInputFailure = ErrorContext & {
	readonly codexInputIssue: CodexInputIssue.MalformedPayload;
};

function createCodexInputFailure(operation: string): CodexInputFailure {
	return {
		...createErrorContext(new Error("codex hook payload failed validation"), [operation]),
		codexInputIssue: CodexInputIssue.MalformedPayload,
	};
}

/**
 * The parsed invocation the pipeline consumes.
 *
 * A rejected session identifier is carried as a result instead of failing the parse, because Codex already supplied a
 * usable model context: the pipeline injects and reports the identifier problem as a state failure.
 */
export interface CodexHookInput {
	readonly event: CodexHookEvent;
	readonly sessionId: Result<SessionId, DedupeFailure>;
	readonly modelContext: ModelContext;
	readonly freshSession: boolean;
}

type CodexPayloadParseResult =
	| { readonly success: true; readonly data: CodexHookPayload }
	| { readonly success: false };

function isFreshSessionSource(source: CodexSessionSource | null | undefined): boolean {
	if (source === undefined || source === null) {
		return false;
	}
	return FRESH_SESSION_SOURCES.includes(source);
}

function projectCodexPayload(parsed: CodexPayloadParseResult): Result<CodexHookInput, CodexInputFailure> {
	if (!parsed.success) {
		return err(createCodexInputFailure("validate_codex_payload"));
	}

	const payload = parsed.data;
	const freshSession = payload.hook_event_name === CodexHookEvent.SessionStart && isFreshSessionSource(payload.source);

	return ok({
		event: payload.hook_event_name,
		sessionId: parseSessionId(payload.session_id),
		modelContext: normalizeModelContext({
			model: payload.model ?? null,
			reasoningLevel: null,
			battleMode: false,
		}),
		freshSession,
	});
}

/**
 * Parses the JSON text Codex writes to hook stdin.
 *
 * A JSON decoding failure is one variant of the input-boundary failure, because nothing downstream can be trusted.
 * Every other exception is a defect and keeps travelling to the process edge unchanged.
 */
export function parseCodexHookStdin(stdin: string): Result<CodexHookInput, CodexInputFailure> {
	try {
		return projectCodexPayload(CodexHookPayloadSchema.safeParse(JSON.parse(stdin)));
	} catch (error) {
		if (error instanceof SyntaxError) {
			return err(createCodexInputFailure("decode_codex_stdin"));
		}
		throw error;
	}
}
