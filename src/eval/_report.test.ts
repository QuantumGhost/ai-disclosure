import { describe, expect, it } from "vitest";

import { EvalCaseCategory } from "./_corpus.ts";
import { EvalFailureReason, EvalVerdict } from "./_grader.ts";
import {
	createEvalReport,
	EvalHarness,
	EvalOperationalIssue,
	type EvalOperationalRecord,
	EvalReportSchema,
	type EvalTrialRecord,
	EvalVariant,
	encodeEvalReport,
	operationalDetail,
	sanitizeExitDetail,
	summarizeEvalTrials,
} from "./_report.ts";

function trial(overrides: Partial<EvalTrialRecord> = {}): EvalTrialRecord {
	return {
		caseId: "pr-primary",
		category: EvalCaseCategory.Positive,
		variant: EvalVariant.Injected,
		verdict: EvalVerdict.Passed,
		reasons: [],
		durationMs: 1200,
		injectionObserved: true,
		...overrides,
	};
}

function operational(overrides: Partial<EvalOperationalRecord> = {}): EvalOperationalRecord {
	return {
		caseId: "pr-primary",
		category: EvalCaseCategory.Positive,
		variant: EvalVariant.Injected,
		issue: EvalOperationalIssue.TimedOut,
		detail: operationalDetail(EvalOperationalIssue.TimedOut),
		...overrides,
	};
}

function sampleReport() {
	return createEvalReport({
		harness: EvalHarness.Pi,
		harnessVersion: "1.8.0",
		modelId: "opencode-go/deepseek-v4.1-flash",
		generatedAt: "2026-12-09T00:00:00.000Z",
		trials: [
			trial(),
			trial({ caseId: "pr-assisted", verdict: EvalVerdict.Failed, reasons: [EvalFailureReason.WrongDisclosure] }),
			trial({
				caseId: "fallback-pr-primary",
				category: EvalCaseCategory.Fallback,
				variant: EvalVariant.ModelFree,
			}),
			trial({
				caseId: "negative-long-option",
				category: EvalCaseCategory.Negative,
				verdict: EvalVerdict.Failed,
				reasons: [EvalFailureReason.UnsolicitedDisclosure],
			}),
		],
		operationalFailures: [operational({ caseId: "issue-drafted" })],
	});
}

describe("summarizeEvalTrials", () => {
	it("counts nothing for an empty run", () => {
		const summary = summarizeEvalTrials([], []);
		expect(summary).toEqual({
			totalCases: 0,
			passed: 0,
			failed: 0,
			operationalFailures: 0,
			passRate: 0,
			byCategory: {
				[EvalCaseCategory.Positive]: { total: 0, passed: 0, failed: 0, operationalFailures: 0 },
				[EvalCaseCategory.Fallback]: { total: 0, passed: 0, failed: 0, operationalFailures: 0 },
				[EvalCaseCategory.Negative]: { total: 0, passed: 0, failed: 0, operationalFailures: 0 },
			},
		});
	});

	it("separates grading failures from operational failures per category", () => {
		const summary = summarizeEvalTrials(
			[
				trial(),
				trial({ verdict: EvalVerdict.Failed, reasons: [EvalFailureReason.GuessedModel] }),
				trial({ caseId: "fallback-pr-primary", category: EvalCaseCategory.Fallback }),
				trial({ caseId: "negative-explain-failure", category: EvalCaseCategory.Negative }),
			],
			[operational({ category: EvalCaseCategory.Negative })],
		);

		expect(summary.totalCases).toBe(4);
		expect(summary.passed).toBe(3);
		expect(summary.failed).toBe(1);
		expect(summary.operationalFailures).toBe(1);
		expect(summary.passRate).toBeCloseTo(0.75);
		expect(summary.byCategory[EvalCaseCategory.Positive]).toEqual({
			total: 2,
			passed: 1,
			failed: 1,
			operationalFailures: 0,
		});
		expect(summary.byCategory[EvalCaseCategory.Fallback]).toEqual({
			total: 1,
			passed: 1,
			failed: 0,
			operationalFailures: 0,
		});
		expect(summary.byCategory[EvalCaseCategory.Negative]).toEqual({
			total: 1,
			passed: 1,
			failed: 0,
			operationalFailures: 1,
		});
	});
});

describe("createEvalReport", () => {
	it("records the corpus revision, harness identity, and summary", () => {
		const report = sampleReport();

		expect(report.reportVersion).toBe("1");
		expect(report.corpusRevision).not.toBe("");
		expect(report.harness).toBe(EvalHarness.Pi);
		expect(report.harnessVersion).toBe("1.8.0");
		expect(report.summary.totalCases).toBe(4);
		expect(report.trials).toHaveLength(4);
		expect(report.operationalFailures).toHaveLength(1);
	});
});

describe("encodeEvalReport", () => {
	it("round-trips a report through the schema", () => {
		const report = sampleReport();
		const parsed = EvalReportSchema.parse(JSON.parse(encodeEvalReport(report)));

		expect(parsed).toEqual(report);
	});

	it("writes valid JSON that carries no prompt, response, path, or environment value", () => {
		const encoded = encodeEvalReport(sampleReport());

		expect(EvalReportSchema.safeParse(JSON.parse(encoded)).success).toBe(true);
		expect(encoded).not.toContain("/Users/");
		expect(encoded).not.toContain("/tmp/");
		expect(encoded).not.toContain("HOME");
		expect(encoded).not.toContain("auth");
		expect(encoded).not.toContain("Reply with");
	});

	it("rejects a report with a wrong version", () => {
		const report = EvalReportSchema.parse(JSON.parse(encodeEvalReport(sampleReport())));

		expect(EvalReportSchema.safeParse({ ...report, reportVersion: "2" }).success).toBe(false);
	});
});

describe("sanitized operational details", () => {
	it("maps every operational issue to a static label", () => {
		for (const issue of Object.values(EvalOperationalIssue)) {
			const detail = operationalDetail(issue);
			expect(detail.length).toBeGreaterThan(0);
			expect(detail).not.toContain("/");
		}
	});

	it("reports an exit status without any command text", () => {
		expect(sanitizeExitDetail(1)).toBe("process exited with status 1");
		expect(sanitizeExitDetail(null)).toBe("process terminated without an exit status");
	});
});
