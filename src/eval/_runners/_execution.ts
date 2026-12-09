import type { Result } from "../../result/result.ts";
import type { EvalCase } from "../_corpus.ts";
import {
	EvalOperationalIssue,
	type EvalOperationalRecord,
	type EvalTrialRecord,
	operationalDetail,
	sanitizeExitDetail,
} from "../_report.ts";
import { type HarnessTranscript, recordOperationalFailure, recordTrial } from "../_trial.ts";
import type { EvalTranscriptFailure } from "./_args.ts";
import { type HarnessProcessPlan, runHarnessProcess } from "./_workspace.ts";

/**
 * One harness trial: the process to run plus the harness-specific transcript and injection projection.
 */
interface TrialExecutionPlan<TTranscript extends HarnessTranscript> {
	readonly process: HarnessProcessPlan;
	readonly evalCase: EvalCase;
	readonly modelId: string;
	readonly parseTranscript: (stdout: string) => Result<TTranscript, EvalTranscriptFailure>;
	readonly injectionObserved: (transcript: TTranscript) => boolean | Promise<boolean>;
	/** How a zero-exit transcript failure maps onto an operational issue; defaults to "no transcript". */
	readonly issueForTranscriptFailure?: (issue: EvalTranscriptFailure["transcriptIssue"]) => EvalOperationalIssue;
}

interface TrialExecutionOutcome {
	readonly trial: EvalTrialRecord | null;
	readonly failure: EvalOperationalRecord | null;
}

function issueForNonZeroExit(): EvalOperationalIssue {
	return EvalOperationalIssue.NonZeroExit;
}

/**
 * Runs one trial and projects it into either a graded record or an operational failure.
 *
 * The runners share this projection so every harness reports a missing executable, a timeout, a nonzero exit, and a
 * transcript failure the same way, and no harness output ever reaches a report.
 */
export async function executeTrial<TTranscript extends HarnessTranscript>(
	plan: TrialExecutionPlan<TTranscript>,
): Promise<TrialExecutionOutcome> {
	const startedAt = performance.now();
	const outcome = await runHarnessProcess(plan.process);
	const durationMs = performance.now() - startedAt;

	if (outcome.isErr()) {
		const issue = outcome.error.runnerIssue;
		return {
			trial: null,
			failure: recordOperationalFailure(plan.evalCase, issue, operationalDetail(issue)),
		};
	}

	const transcript = plan.parseTranscript(outcome.value.stdout);
	if (transcript.isErr()) {
		const zeroExit = outcome.value.exitCode === 0;
		const issue = zeroExit
			? (plan.issueForTranscriptFailure?.(transcript.error.transcriptIssue) ?? EvalOperationalIssue.NoTranscript)
			: issueForNonZeroExit();
		const detail = zeroExit ? operationalDetail(issue) : sanitizeExitDetail(outcome.value.exitCode);
		return { trial: null, failure: recordOperationalFailure(plan.evalCase, issue, detail) };
	}

	if (transcript.value.failed) {
		return {
			trial: null,
			failure: recordOperationalFailure(plan.evalCase, issueForNonZeroExit(), operationalDetail(issueForNonZeroExit())),
		};
	}

	return {
		trial: recordTrial({
			evalCase: plan.evalCase,
			modelId: plan.modelId,
			durationMs,
			injectionObserved: await plan.injectionObserved(transcript.value),
			transcript: transcript.value,
		}),
		failure: null,
	};
}
