import {
	computeSignature,
	type DedupeFailure,
	type DedupeStore,
	type SessionId,
	shouldInject,
} from "../core/dedupe.ts";
import type { ModelContext } from "../core/model_context.ts";
import type { Result } from "../result/result.ts";

/**
 * The static diagnostic lines an adapter may write to stderr.
 *
 * Each line is a fixed constant with no external input, credential, identifier, or payload value.
 */
export enum HookDiagnostic {
	SessionIdRejected = "ai-disclosure hook: session identifier rejected; the injected context was not persisted",
	StateReadFailed = "ai-disclosure hook: dedupe state could not be read; the injected context was not persisted",
	StateWriteFailed = "ai-disclosure hook: dedupe state could not be written; the injected context was not persisted",
}

/**
 * The two outcomes every adapter maps onto its own envelope.
 */
export enum HookDecision {
	Inject = "inject",
	Skip = "skip",
}

export interface HookPipelineInput {
	readonly sessionId: Result<SessionId, DedupeFailure>;
	readonly context: ModelContext;
	readonly freshSession: boolean;
}

interface HookPipelineOutcome {
	readonly decision: HookDecision;
	readonly diagnostics: readonly HookDiagnostic[];
}

/**
 * Applies the shared dedupe rules and persists the new signature.
 *
 * An invalid session identifier or an unavailable store is a dedupe/state failure, not an input failure: the model
 * context is already valid, so the pipeline still injects and reports only a static diagnostic. When the recorded
 * signature matches, nothing is written and the caller emits its empty envelope.
 *
 * A failed read short-circuits to injection: persistence is genuinely skipped, so exactly one diagnostic line is
 * reported and a store that cannot be read is never also asked to write.
 */
export async function decideInjection(input: HookPipelineInput, store: DedupeStore): Promise<HookPipelineOutcome> {
	if (input.sessionId.isErr()) {
		return { decision: HookDecision.Inject, diagnostics: [HookDiagnostic.SessionIdRejected] };
	}

	const sessionId = input.sessionId.value;
	const readResult = await store.read(sessionId);
	if (readResult.isErr()) {
		return { decision: HookDecision.Inject, diagnostics: [HookDiagnostic.StateReadFailed] };
	}
	const record = readResult.value;

	if (!shouldInject({ record, context: input.context, freshSession: input.freshSession })) {
		return { decision: HookDecision.Skip, diagnostics: [] };
	}

	const writeResult = await store.write(sessionId, { signature: computeSignature(input.context) });
	if (writeResult.isErr()) {
		return { decision: HookDecision.Inject, diagnostics: [HookDiagnostic.StateWriteFailed] };
	}
	return { decision: HookDecision.Inject, diagnostics: [] };
}
