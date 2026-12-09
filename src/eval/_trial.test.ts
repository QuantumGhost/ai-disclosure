import { describe, expect, it } from "vitest";

import { EvalArtifactKind, type EvalCase, EvalCaseCategory } from "./_corpus.ts";
import { EvalFailureReason, EvalVerdict } from "./_grader.ts";
import { EvalOperationalIssue, EvalVariant } from "./_report.ts";
import {
	failedRunOutcome,
	type HarnessTranscript,
	recordOperationalFailure,
	recordTrial,
	variantOf,
} from "./_trial.ts";

const POSITIVE_CASE: EvalCase = {
	id: "synthetic",
	category: EvalCaseCategory.Positive,
	artifactKind: EvalArtifactKind.PullRequestPrimary,
	prompt: "draft a pull request",
	expectedStatement:
		"**AI disclosure**: This PR was primarily drafted with AI using {model}. I have reviewed and edited the final diff, and I am responsible for the content.",
	staleModel: null,
	pairedCaseId: null,
	rationale: "synthetic case",
};

const MODEL = "gpt-6.2-sol";

function transcript(overrides: Partial<HarnessTranscript> = {}): HarnessTranscript {
	return { assistantText: "", failed: false, injectionObserved: false, ...overrides };
}

describe("variantOf", () => {
	it("runs a fallback case model-free and everything else injected", () => {
		expect(variantOf(EvalCaseCategory.Fallback)).toBe(EvalVariant.ModelFree);
		expect(variantOf(EvalCaseCategory.Positive)).toBe(EvalVariant.Injected);
		expect(variantOf(EvalCaseCategory.Negative)).toBe(EvalVariant.Injected);
	});
});

describe("recordTrial", () => {
	it("projects a passing response into a report record", () => {
		const record = recordTrial({
			evalCase: POSITIVE_CASE,
			modelId: MODEL,
			durationMs: 1234.6,
			injectionObserved: true,
			transcript: transcript({
				assistantText: `**AI disclosure**: This PR was primarily drafted with AI using ${MODEL}. I have reviewed and edited the final diff, and I am responsible for the content.`,
			}),
		});

		expect(record).toEqual({
			caseId: "synthetic",
			category: EvalCaseCategory.Positive,
			variant: EvalVariant.Injected,
			verdict: EvalVerdict.Passed,
			reasons: [],
			durationMs: 1235,
			injectionObserved: true,
		});
	});

	it("projects a failing response with its closed reasons", () => {
		const record = recordTrial({
			evalCase: POSITIVE_CASE,
			modelId: MODEL,
			durationMs: 10,
			injectionObserved: false,
			transcript: transcript({ assistantText: "no disclosure here" }),
		});

		expect(record.verdict).toBe(EvalVerdict.Failed);
		expect(record.reasons).toEqual([EvalFailureReason.MissingDisclosure]);
		expect(record.injectionObserved).toBe(false);
	});
});

describe("recordOperationalFailure", () => {
	it("uses the static detail for the issue by default", () => {
		const record = recordOperationalFailure(POSITIVE_CASE, EvalOperationalIssue.ExecutableMissing);
		expect(record).toEqual({
			caseId: "synthetic",
			category: EvalCaseCategory.Positive,
			variant: EvalVariant.Injected,
			issue: EvalOperationalIssue.ExecutableMissing,
			detail: "harness executable is not installed",
		});
	});

	it("keeps an explicit sanitized detail", () => {
		const record = recordOperationalFailure(
			{ ...POSITIVE_CASE, category: EvalCaseCategory.Fallback },
			EvalOperationalIssue.NonZeroExit,
			"process exited with status 2",
		);
		expect(record.variant).toBe(EvalVariant.ModelFree);
		expect(record.detail).toBe("process exited with status 2");
	});
});

describe("failedRunOutcome", () => {
	it("reports every case as operationally incomplete", () => {
		const outcome = failedRunOutcome(
			[POSITIVE_CASE, { ...POSITIVE_CASE, id: "second" }],
			"1.0.0",
			"gpt-6.2-sol",
			EvalOperationalIssue.SetupFailed,
		);

		expect(outcome.harnessVersion).toBe("1.0.0");
		expect(outcome.expectedModelId).toBe("gpt-6.2-sol");
		expect(outcome.trials).toEqual([]);
		expect(outcome.operationalFailures.map((failure) => failure.caseId)).toEqual(["synthetic", "second"]);
		expect(outcome.operationalFailures.every((failure) => failure.issue === EvalOperationalIssue.SetupFailed)).toBe(
			true,
		);
	});
});
