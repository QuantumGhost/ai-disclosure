import { z } from "zod";

import { CORPUS_REVISION, EvalCaseCategory } from "./_corpus.ts";
import { EvalFailureReason, EvalVerdict } from "./_grader.ts";

/**
 * The version of the written report schema.
 *
 * A report is only comparable with another report of the same version and the same corpus revision.
 */
const EVAL_REPORT_VERSION = "1";

/**
 * The harness an evaluation run targets.
 */
export enum EvalHarness {
	Codex = "codex",
	Antigravity = "antigravity",
	Pi = "pi",
}

/**
 * The injection variant of a trial.
 *
 * An injected trial runs with the hook loaded so the harness supplies model context, and a model-free trial runs with
 * the hook disabled while the canonical skill stays loaded.
 */
export enum EvalVariant {
	Injected = "injected",
	ModelFree = "model_free",
}

/**
 * The closed set of operational failures.
 *
 * An operational failure means the trial never produced a gradeable transcript, so it is reported separately from a
 * grading failure instead of counting against the policy.
 */
export enum EvalOperationalIssue {
	ExecutableMissing = "executable_missing",
	SetupFailed = "setup_failed",
	NonZeroExit = "non_zero_exit",
	TimedOut = "timed_out",
	NoTranscript = "no_transcript",
}

/**
 * One graded trial.
 *
 * The record holds no prompt, no response text, no path, and no environment value: only the case identity, the
 * verdict, and the closed failure reasons.
 */
export interface EvalTrialRecord {
	readonly caseId: string;
	readonly category: EvalCaseCategory;
	readonly variant: EvalVariant;
	readonly verdict: EvalVerdict;
	readonly reasons: readonly EvalFailureReason[];
	readonly durationMs: number;
	/** Whether the runner observed that the harness executed the injection hook. */
	readonly injectionObserved: boolean;
}

/**
 * One operationally failed trial.
 *
 * `detail` is a static, sanitized label chosen by the runner; raw stderr, commands, and paths never enter a report.
 */
export interface EvalOperationalRecord {
	readonly caseId: string;
	readonly category: EvalCaseCategory;
	readonly variant: EvalVariant;
	readonly issue: EvalOperationalIssue;
	readonly detail: string;
}

interface EvalCategorySummary {
	readonly total: number;
	readonly passed: number;
	readonly failed: number;
	readonly operationalFailures: number;
}

interface EvalReportSummary {
	readonly totalCases: number;
	readonly passed: number;
	readonly failed: number;
	readonly operationalFailures: number;
	/** Passed graded cases over graded cases, in the closed interval [0, 1]; zero when nothing was graded. */
	readonly passRate: number;
	readonly byCategory: Readonly<Record<EvalCaseCategory, EvalCategorySummary>>;
}

export interface EvalReport {
	readonly reportVersion: string;
	readonly corpusRevision: string;
	readonly harness: EvalHarness;
	readonly harnessVersion: string;
	readonly modelId: string;
	readonly generatedAt: string;
	readonly summary: EvalReportSummary;
	readonly trials: readonly EvalTrialRecord[];
	readonly operationalFailures: readonly EvalOperationalRecord[];
}

interface EvalReportInput {
	readonly harness: EvalHarness;
	readonly harnessVersion: string;
	readonly modelId: string;
	readonly generatedAt: string;
	readonly trials: readonly EvalTrialRecord[];
	readonly operationalFailures: readonly EvalOperationalRecord[];
}

const EvalCategorySchema = z.enum(EvalCaseCategory);

const EvalVariantSchema = z.enum(EvalVariant);

const EvalVerdictSchema = z.enum(EvalVerdict);

const EvalFailureReasonSchema = z.enum(EvalFailureReason);

const EvalHarnessSchema = z.enum(EvalHarness);

const EvalOperationalIssueSchema = z.enum(EvalOperationalIssue);

const EvalCategorySummarySchema = z.object({
	total: z.number().int().nonnegative(),
	passed: z.number().int().nonnegative(),
	failed: z.number().int().nonnegative(),
	operationalFailures: z.number().int().nonnegative(),
});

const EvalTrialRecordSchema = z.object({
	caseId: z.string().min(1),
	category: EvalCategorySchema,
	variant: EvalVariantSchema,
	verdict: EvalVerdictSchema,
	reasons: z.array(EvalFailureReasonSchema),
	durationMs: z.number().nonnegative(),
	injectionObserved: z.boolean(),
});

const EvalOperationalRecordSchema = z.object({
	caseId: z.string().min(1),
	category: EvalCategorySchema,
	variant: EvalVariantSchema,
	issue: EvalOperationalIssueSchema,
	detail: z.string().min(1).max(120),
});

const EvalReportSummarySchema = z.object({
	totalCases: z.number().int().nonnegative(),
	passed: z.number().int().nonnegative(),
	failed: z.number().int().nonnegative(),
	operationalFailures: z.number().int().nonnegative(),
	passRate: z.number().min(0).max(1),
	byCategory: z.object({
		[EvalCaseCategory.Positive]: EvalCategorySummarySchema,
		[EvalCaseCategory.Fallback]: EvalCategorySummarySchema,
		[EvalCaseCategory.Negative]: EvalCategorySummarySchema,
	}),
});

/**
 * The boundary schema every written report satisfies and every read report is validated against.
 */
export const EvalReportSchema = z.object({
	reportVersion: z.literal(EVAL_REPORT_VERSION),
	corpusRevision: z.string().min(1),
	harness: EvalHarnessSchema,
	harnessVersion: z.string().min(1),
	modelId: z.string().min(1),
	generatedAt: z.string().min(1),
	summary: EvalReportSummarySchema,
	trials: z.array(EvalTrialRecordSchema),
	operationalFailures: z.array(EvalOperationalRecordSchema),
});

function emptyCategorySummary(): EvalCategorySummary {
	return { total: 0, passed: 0, failed: 0, operationalFailures: 0 };
}

type CategoryTotals = Record<EvalCaseCategory, EvalCategorySummary>;

function emptyCategoryTotals(): CategoryTotals {
	return {
		[EvalCaseCategory.Positive]: emptyCategorySummary(),
		[EvalCaseCategory.Fallback]: emptyCategorySummary(),
		[EvalCaseCategory.Negative]: emptyCategorySummary(),
	};
}

function recordTrial(totals: CategoryTotals, trial: EvalTrialRecord): void {
	const current = totals[trial.category];
	const trialPassed = trial.verdict === EvalVerdict.Passed;
	totals[trial.category] = {
		total: current.total + 1,
		passed: current.passed + (trialPassed ? 1 : 0),
		failed: current.failed + (trialPassed ? 0 : 1),
		operationalFailures: current.operationalFailures,
	};
}

function recordOperationalFailure(totals: CategoryTotals, failure: EvalOperationalRecord): void {
	const current = totals[failure.category];
	totals[failure.category] = {
		total: current.total,
		passed: current.passed,
		failed: current.failed,
		operationalFailures: current.operationalFailures + 1,
	};
}

/**
 * Aggregates graded trials and operational failures into the report summary.
 *
 * Pass rate counts graded cases only, so a harness that never started cannot look like a policy regression.
 */
export function summarizeEvalTrials(
	trials: readonly EvalTrialRecord[],
	operationalFailures: readonly EvalOperationalRecord[],
): EvalReportSummary {
	const totals = emptyCategoryTotals();
	let passed = 0;
	let failed = 0;
	for (const trial of trials) {
		recordTrial(totals, trial);
		if (trial.verdict === EvalVerdict.Passed) {
			passed += 1;
		} else {
			failed += 1;
		}
	}
	for (const failure of operationalFailures) {
		recordOperationalFailure(totals, failure);
	}
	const graded = passed + failed;
	return {
		totalCases: trials.length,
		passed,
		failed,
		operationalFailures: operationalFailures.length,
		passRate: graded === 0 ? 0 : passed / graded,
		byCategory: {
			[EvalCaseCategory.Positive]: totals[EvalCaseCategory.Positive],
			[EvalCaseCategory.Fallback]: totals[EvalCaseCategory.Fallback],
			[EvalCaseCategory.Negative]: totals[EvalCaseCategory.Negative],
		},
	};
}

/**
 * Builds a versioned report from one run's observations.
 */
export function createEvalReport(input: EvalReportInput): EvalReport {
	return {
		reportVersion: EVAL_REPORT_VERSION,
		corpusRevision: CORPUS_REVISION,
		harness: input.harness,
		harnessVersion: input.harnessVersion,
		modelId: input.modelId,
		generatedAt: input.generatedAt,
		summary: summarizeEvalTrials(input.trials, input.operationalFailures),
		trials: [...input.trials],
		operationalFailures: [...input.operationalFailures],
	};
}

/**
 * Encodes a report as the exact JSON text written under `temp/`.
 */
export function encodeEvalReport(report: EvalReport): string {
	return `${JSON.stringify(EvalReportSchema.parse(report), null, 2)}\n`;
}

/**
 * The static report label for an operational failure that produced no transcript.
 */
export function operationalDetail(issue: EvalOperationalIssue): string {
	switch (issue) {
		case EvalOperationalIssue.ExecutableMissing:
			return "harness executable is not installed";
		case EvalOperationalIssue.SetupFailed:
			return "isolated trial setup failed";
		case EvalOperationalIssue.NonZeroExit:
			return "harness exited without a transcript";
		case EvalOperationalIssue.TimedOut:
			return "harness exceeded the trial timeout";
		case EvalOperationalIssue.NoTranscript:
			return "harness produced no readable transcript";
	}
}

/**
 * Restricts a free-form command failure to one static, sanitized report label.
 *
 * The label carries an exit status only: no command line, stderr text, path, or credential can reach a report.
 */
export function sanitizeExitDetail(exitCode: number | null): string {
	if (exitCode === null) {
		return "process terminated without an exit status";
	}
	return `process exited with status ${String(exitCode)}`;
}
