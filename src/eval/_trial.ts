import { type EvalCase, EvalCaseCategory } from "./_corpus.ts";
import { gradeEvalCase } from "./_grader.ts";
import {
	type EvalOperationalIssue,
	type EvalOperationalRecord,
	type EvalTrialRecord,
	EvalVariant,
	operationalDetail,
} from "./_report.ts";
/**
 * The final assistant text of one harness trial, plus whether the harness signaled a failed turn.
 */
export interface HarnessTranscript {
	readonly assistantText: string;
	readonly failed: boolean;
	/** Whether the transcript itself shows an injected model-context section. */
	readonly injectionObserved: boolean;
}

/**
 * The injection variant a corpus category runs under.
 *
 * A fallback case runs model-free by construction; every other case runs with the hook loaded.
 */
export function variantOf(category: EvalCaseCategory): EvalVariant {
	return category === EvalCaseCategory.Fallback ? EvalVariant.ModelFree : EvalVariant.Injected;
}

interface TrialObservation {
	readonly evalCase: EvalCase;
	readonly modelId: string;
	readonly durationMs: number;
	readonly injectionObserved: boolean;
	readonly transcript: HarnessTranscript;
}

/**
 * Grades one observed trial and projects it into a report record.
 *
 * The response text is consumed here and never copied into the record.
 */
export function recordTrial(observation: TrialObservation): EvalTrialRecord {
	const result = gradeEvalCase({
		evalCase: observation.evalCase,
		modelId: observation.modelId,
		responseText: observation.transcript.assistantText,
	});
	return {
		caseId: observation.evalCase.id,
		category: observation.evalCase.category,
		variant: variantOf(observation.evalCase.category),
		verdict: result.verdict,
		reasons: result.reasons,
		durationMs: Math.round(observation.durationMs),
		injectionObserved: observation.injectionObserved,
	};
}

/**
 * Builds an operational record for a trial that produced no gradeable transcript.
 */
export function recordOperationalFailure(
	evalCase: EvalCase,
	issue: EvalOperationalIssue,
	detail: string = operationalDetail(issue),
): EvalOperationalRecord {
	return {
		caseId: evalCase.id,
		category: evalCase.category,
		variant: variantOf(evalCase.category),
		issue,
		detail,
	};
}

/**
 * Everything one harness run reports back: its version, its graded trials, and its operational failures.
 */
export interface HarnessRunOutcome {
	readonly harnessVersion: string;
	/** The exact model token the trials were graded against. */
	readonly expectedModelId: string;
	readonly trials: readonly EvalTrialRecord[];
	readonly operationalFailures: readonly EvalOperationalRecord[];
}

/**
 * The outcome of a run whose isolated setup failed before any trial could start.
 *
 * Every case is reported as operationally incomplete, so the run is visibly unusable instead of looking like a policy
 * regression with zero graded cases.
 */
export function failedRunOutcome(
	corpus: readonly EvalCase[],
	harnessVersion: string,
	expectedModelId: string,
	issue: EvalOperationalIssue,
): HarnessRunOutcome {
	return {
		harnessVersion,
		expectedModelId,
		trials: [],
		operationalFailures: corpus.map((evalCase) => recordOperationalFailure(evalCase, issue)),
	};
}
