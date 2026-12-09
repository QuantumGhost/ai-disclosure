import { describe, expect, it } from "vitest";
import {
	DEFAULT_EVAL_TIMEOUT_MS,
	EvalCliIssue,
	formatReportSummary,
	localDateStamp,
	outputFilePath,
	parseEvalArguments,
	reportSucceeded,
	resolveModelId,
} from "./_cli.ts";
import { EvalCaseCategory } from "./_corpus.ts";
import { EvalFailureReason, EvalVerdict } from "./_grader.ts";
import { createEvalReport, EvalHarness, EvalOperationalIssue, type EvalTrialRecord, EvalVariant } from "./_report.ts";

function optionsOf(argv: readonly string[]) {
	const parsed = parseEvalArguments(argv);
	if (parsed.isErr()) {
		throw new Error(`expected a valid parse for ${argv.join(" ")}`);
	}
	return parsed.value;
}

function issueOf(argv: readonly string[]): EvalCliIssue | null {
	const parsed = parseEvalArguments(argv);
	return parsed.isErr() ? parsed.error.cliIssue : null;
}

function trial(overrides: Partial<EvalTrialRecord> = {}): EvalTrialRecord {
	return {
		caseId: "pr-primary",
		category: EvalCaseCategory.Positive,
		variant: EvalVariant.Injected,
		verdict: EvalVerdict.Passed,
		reasons: [],
		durationMs: 10,
		injectionObserved: true,
		...overrides,
	};
}

describe("parseEvalArguments", () => {
	it("defaults to every harness, the documented timeout, and no overrides", () => {
		expect(optionsOf([])).toEqual({
			harnesses: [EvalHarness.Codex, EvalHarness.Antigravity, EvalHarness.Pi],
			modelId: null,
			outPath: null,
			timeoutMs: DEFAULT_EVAL_TIMEOUT_MS,
		});
	});

	it("selects one harness", () => {
		expect(optionsOf(["--harness", "pi"]).harnesses).toEqual([EvalHarness.Pi]);
	});

	it("selects every harness with the all selector and de-duplicates repeats", () => {
		expect(optionsOf(["--harness", "all"]).harnesses).toEqual([
			EvalHarness.Codex,
			EvalHarness.Antigravity,
			EvalHarness.Pi,
		]);
		expect(optionsOf(["--harness", "pi", "--harness", "pi"]).harnesses).toEqual([EvalHarness.Pi]);
	});

	it("reads the model, output, and timeout overrides", () => {
		const options = optionsOf([
			"--harness",
			"codex",
			"--model",
			"gpt-6.2-sol",
			"--out",
			"temp/report.json",
			"--timeout-ms",
			"60000",
		]);
		expect(options.modelId).toBe("gpt-6.2-sol");
		expect(options.outPath).toBe("temp/report.json");
		expect(options.timeoutMs).toBe(60_000);
	});

	it("tolerates the argument separator a package manager forwards", () => {
		expect(optionsOf(["--", "--harness", "pi"]).harnesses).toEqual([EvalHarness.Pi]);
	});

	it("rejects an unknown flag", () => {
		expect(issueOf(["--nope"])).toBe(EvalCliIssue.UnknownFlag);
	});

	it("rejects a flag without a value", () => {
		expect(issueOf(["--harness"])).toBe(EvalCliIssue.MissingValue);
		expect(issueOf(["--model"])).toBe(EvalCliIssue.MissingValue);
		expect(issueOf(["--out"])).toBe(EvalCliIssue.MissingValue);
		expect(issueOf(["--timeout-ms"])).toBe(EvalCliIssue.MissingValue);
	});

	it("rejects an unknown harness", () => {
		expect(issueOf(["--harness", "cursor"])).toBe(EvalCliIssue.UnknownHarness);
	});

	it("rejects a non-positive timeout", () => {
		expect(issueOf(["--timeout-ms", "0"])).toBe(EvalCliIssue.InvalidTimeout);
		expect(issueOf(["--timeout-ms", "soon"])).toBe(EvalCliIssue.InvalidTimeout);
	});
});

describe("resolveModelId", () => {
	it("uses a documented default per harness and honours an override", () => {
		const defaults = optionsOf([]);
		expect(resolveModelId(defaults, EvalHarness.Codex)).toBe("gpt-6.2-sol");
		expect(resolveModelId(defaults, EvalHarness.Antigravity)).toBe("gemini-4-neon-low");
		expect(resolveModelId(defaults, EvalHarness.Pi)).toBe("opencode-go/deepseek-v4.1-flash");
		const overridden = optionsOf(["--model", "custom-model"]);
		expect(resolveModelId(overridden, EvalHarness.Pi)).toBe("custom-model");
	});
});

describe("localDateStamp", () => {
	it("formats a local calendar date with zero padding", () => {
		expect(localDateStamp(new Date(2026, 11, 9, 1, 30))).toBe("2026-12-09");
		expect(localDateStamp(new Date(2026, 0, 2, 23, 59))).toBe("2026-01-02");
	});
});

describe("outputFilePath", () => {
	it("writes the requested file for one harness", () => {
		const options = optionsOf(["--harness", "pi", "--out", "temp/eval-2026-12-09/pi.json"]);
		expect(outputFilePath(options, EvalHarness.Pi, "2026-12-09")).toBe("temp/eval-2026-12-09/pi.json");
	});

	it("appends the harness name inside a requested directory", () => {
		const options = optionsOf(["--harness", "pi", "--out", "temp/eval"]);
		expect(outputFilePath(options, EvalHarness.Pi, "2026-12-09")).toBe("temp/eval/pi.json");
	});

	it("uses the dated default directory", () => {
		expect(outputFilePath(optionsOf(["--harness", "codex"]), EvalHarness.Codex, "2026-12-09")).toBe(
			"temp/eval-2026-12-09/codex.json",
		);
	});

	it("keeps one report per harness for a multi-harness run", () => {
		const options = optionsOf(["--harness", "all", "--out", "temp/eval-run"]);
		expect(outputFilePath(options, EvalHarness.Codex, "2026-12-09")).toBe("temp/eval-run/codex.json");
		expect(outputFilePath(options, EvalHarness.Pi, "2026-12-09")).toBe("temp/eval-run/pi.json");
	});
});

describe("report summary formatting", () => {
	function reportWith(trials: readonly EvalTrialRecord[], failures = 0) {
		return createEvalReport({
			harness: EvalHarness.Codex,
			harnessVersion: "0.174.0",
			modelId: "gpt-6.2-sol",
			generatedAt: "2026-12-09T00:00:00.000Z",
			trials,
			operationalFailures: Array.from({ length: failures }, (_, index) => ({
				caseId: `incomplete-${String(index)}`,
				category: EvalCaseCategory.Positive,
				variant: EvalVariant.Injected,
				issue: EvalOperationalIssue.TimedOut,
				detail: "harness exceeded the trial timeout",
			})),
		});
	}

	it("summarizes a passing run", () => {
		const report = reportWith([trial()]);
		const summary = formatReportSummary(report);
		expect(summary).toContain("codex 0.174.0 gpt-6.2-sol: 1/1 passed");
		expect(summary).toContain("positive 1/1");
		expect(reportSucceeded(report)).toBe(true);
	});

	it("lists failed cases and operational failures", () => {
		const report = reportWith(
			[
				trial({
					caseId: "pr-assisted",
					verdict: EvalVerdict.Failed,
					reasons: [EvalFailureReason.WrongDisclosure, EvalFailureReason.MissingResponsibility],
				}),
			],
			1,
		);
		const summary = formatReportSummary(report);
		expect(summary).toContain("failed pr-assisted: wrong_disclosure, missing_responsibility");
		expect(summary).toContain("incomplete incomplete-0: timed_out");
		expect(reportSucceeded(report)).toBe(false);
	});

	it("does not claim success when only an operational failure occurred", () => {
		expect(reportSucceeded(reportWith([trial()], 1))).toBe(false);
	});
});
