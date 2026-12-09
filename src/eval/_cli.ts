import { parseArgs } from "node:util";

import { err, ok } from "neverthrow";

import { createErrorContext, type ErrorContext, type Result } from "../result/result.ts";
import { EvalCaseCategory } from "./_corpus.ts";
import { EvalVerdict } from "./_grader.ts";
import { EvalHarness, type EvalReport } from "./_report.ts";

/**
 * The default trial timeout: three minutes per case.
 */
export const DEFAULT_EVAL_TIMEOUT_MS = 180_000;

const HARNESS_ALL = "all";

const ARGUMENT_SEPARATOR = "--";

/**
 * The default model each harness is evaluated with.
 *
 * The values are the fast models the verified live runs used, so the documented command needs no model argument.
 */
const DEFAULT_MODELS: Readonly<Record<EvalHarness, string>> = {
	[EvalHarness.Codex]: "gpt-6.2-sol",
	[EvalHarness.Antigravity]: "gemini-4-neon-low",
	[EvalHarness.Pi]: "opencode-go/deepseek-v4.1-flash",
};

const ALL_HARNESSES: readonly EvalHarness[] = [EvalHarness.Codex, EvalHarness.Antigravity, EvalHarness.Pi];

/**
 * The options the evaluation command accepts.
 *
 * Every value is a string because the command validates the timeout itself, so a malformed value is a typed failure
 * instead of a parser exception.
 */
const CLI_OPTIONS = {
	harness: { type: "string", multiple: true },
	model: { type: "string" },
	out: { type: "string" },
	"timeout-ms": { type: "string" },
} as const;

interface ParsedCliValues {
	readonly harness?: string[] | undefined;
	readonly model?: string | undefined;
	readonly out?: string | undefined;
	readonly "timeout-ms"?: string | undefined;
}

/**
 * The closed set of evaluation-CLI failures.
 */
export enum EvalCliIssue {
	UnknownFlag = "unknown_flag",
	MissingValue = "missing_value",
	UnknownHarness = "unknown_harness",
	InvalidTimeout = "invalid_timeout",
}

interface EvalCliFailure extends ErrorContext {
	readonly cliIssue: EvalCliIssue;
	readonly argument: string;
}

interface EvalCliOptions {
	readonly harnesses: readonly EvalHarness[];
	/** The model override that applies to every selected harness, or null to use the per-harness default. */
	readonly modelId: string | null;
	/** The report path for a single harness, or the report directory for several harnesses. */
	readonly outPath: string | null;
	readonly timeoutMs: number;
}

const INVALID_OPTION_VALUE_CODE = "ERR_PARSE_ARGS_INVALID_OPTION_VALUE";

function cliFailure(issue: EvalCliIssue, argument: string, label: string): EvalCliFailure {
	return {
		cliIssue: issue,
		argument,
		...createErrorContext(new Error(`ai-disclosure eval: ${label}`), ["eval_cli"]),
	};
}

function harnessOf(value: string): EvalHarness | null {
	const match = ALL_HARNESSES.find((harness) => harness === value);
	if (match !== undefined) {
		return match;
	}
	return null;
}

function parseTimeout(value: string): Result<number, EvalCliFailure> {
	const parsed = Number.parseInt(value, 10);
	if (!Number.isInteger(parsed) || parsed < 1) {
		return err(cliFailure(EvalCliIssue.InvalidTimeout, "timeout-ms", "timeout is not a positive integer"));
	}
	return ok(parsed);
}

function parseFailureOf(error: Error): EvalCliFailure {
	const code = "code" in error ? error.code : undefined;
	const issue = code === INVALID_OPTION_VALUE_CODE ? EvalCliIssue.MissingValue : EvalCliIssue.UnknownFlag;
	return cliFailure(issue, "", "invalid arguments");
}

function withoutSeparator(argv: readonly string[]): readonly string[] {
	const separatorIndex = argv.indexOf(ARGUMENT_SEPARATOR);
	if (separatorIndex < 0) {
		return [...argv];
	}
	return [...argv.slice(0, separatorIndex), ...argv.slice(separatorIndex + 1)];
}

function readValues(argv: readonly string[]): Result<ParsedCliValues, EvalCliFailure> {
	try {
		const { values } = parseArgs({
			args: [...argv],
			options: CLI_OPTIONS,
			strict: true,
			allowPositionals: true,
		});
		return ok(values);
	} catch (error) {
		if (error instanceof Error) {
			return err(parseFailureOf(error));
		}
		throw error;
	}
}

/**
 * Parses the evaluation command's arguments.
 *
 * The parser is pure and total over the documented flags: an unknown flag, a missing value, an unknown harness, or a
 * non-positive timeout is a typed failure instead of a silently ignored argument.
 */
export function parseEvalArguments(argv: readonly string[]): Result<EvalCliOptions, EvalCliFailure> {
	const parsed = readValues(withoutSeparator(argv));
	if (parsed.isErr()) {
		return err(parsed.error);
	}
	const values = parsed.value;

	const harnesses: EvalHarness[] = [];
	for (const name of values.harness ?? []) {
		if (name === HARNESS_ALL) {
			harnesses.push(...ALL_HARNESSES);
			continue;
		}
		const harness = harnessOf(name);
		if (harness === null) {
			return err(cliFailure(EvalCliIssue.UnknownHarness, name, "unknown harness"));
		}
		harnesses.push(harness);
	}

	const timeoutValue = values["timeout-ms"];
	let timeoutMs = DEFAULT_EVAL_TIMEOUT_MS;
	if (timeoutValue !== undefined) {
		const timeout = parseTimeout(timeoutValue);
		if (timeout.isErr()) {
			return err(timeout.error);
		}
		timeoutMs = timeout.value;
	}

	const selected = harnesses.length === 0 ? ALL_HARNESSES : [...new Set(harnesses)];
	return ok({ harnesses: selected, modelId: values.model ?? null, outPath: values.out ?? null, timeoutMs });
}

/**
 * The exact model identifier one harness is evaluated with.
 */
export function resolveModelId(options: EvalCliOptions, harness: EvalHarness): string {
	return options.modelId ?? DEFAULT_MODELS[harness];
}

/**
 * Formats a local calendar date as the `YYYY-MM-DD` stamp a report directory is named after.
 *
 * Local time is used so a run started just after midnight keeps the date the operator sees, instead of landing in the
 * previous day's directory because of the UTC offset.
 */
export function localDateStamp(date: Date): string {
	const month = String(date.getMonth() + 1).padStart(2, "0");
	const day = String(date.getDate()).padStart(2, "0");
	return `${String(date.getFullYear())}-${month}-${day}`;
}

/**
 * The report path for one harness, relative to the repository root.
 *
 * A single-harness run writes exactly the requested file. A multi-harness run treats the requested path as a directory
 * and appends the harness name, so one command never overwrites another harness's report.
 */
export function outputFilePath(options: EvalCliOptions, harness: EvalHarness, stamp: string): string {
	const base = options.outPath === null ? `temp/eval-${stamp}` : options.outPath;
	if (options.harnesses.length === 1) {
		return base.endsWith(".json") ? base : `${base}/${harness}.json`;
	}
	return `${base}/${harness}.json`;
}

function categoryLine(report: EvalReport, category: EvalCaseCategory): string {
	const summary = report.summary.byCategory[category];
	return `${category} ${String(summary.passed)}/${String(summary.total + summary.operationalFailures)}`;
}

/**
 * Formats the human-readable summary printed after a run.
 *
 * The formatted text names harness, model, pass counts, and failed case identifiers only; response text, prompts, and
 * paths stay out of the console summary as well as out of the report.
 */
export function formatReportSummary(report: EvalReport): string {
	const categories = [EvalCaseCategory.Positive, EvalCaseCategory.Fallback, EvalCaseCategory.Negative]
		.map((category) => categoryLine(report, category))
		.join(", ");
	const lines = [
		`${report.harness} ${report.harnessVersion} ${report.modelId}: ${String(report.summary.passed)}/${String(
			report.summary.totalCases,
		)} passed (${categories}), ${String(report.summary.operationalFailures)} operational failures`,
	];
	for (const trial of report.trials) {
		if (trial.verdict === EvalVerdict.Failed) {
			lines.push(`  failed ${trial.caseId}: ${trial.reasons.join(", ")}`);
		}
	}
	for (const failure of report.operationalFailures) {
		lines.push(`  incomplete ${failure.caseId}: ${failure.issue} (${failure.detail})`);
	}
	return lines.join("\n");
}

/**
 * Whether a report describes a complete, passing run.
 */
export function reportSucceeded(report: EvalReport): boolean {
	return report.summary.failed === 0 && report.summary.operationalFailures === 0;
}
