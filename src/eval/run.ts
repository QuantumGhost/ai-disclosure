import { realpathSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	formatReportSummary,
	localDateStamp,
	outputFilePath,
	parseEvalArguments,
	reportSucceeded,
	resolveModelId,
} from "./_cli.ts";
import { EVAL_CORPUS, type EvalCase } from "./_corpus.ts";
import { createEvalReport, EvalHarness, encodeEvalReport } from "./_report.ts";
import { runAntigravityEvaluation } from "./_runners/antigravity.ts";
import { runCodexEvaluation } from "./_runners/codex.ts";
import { runPiEvaluation } from "./_runners/pi.ts";
import type { HarnessRunOutcome } from "./_trial.ts";

/**
 * The repository root every report path is resolved against.
 *
 * The path is derived from this module's own URL so the command never depends on the process working directory.
 */
const REPOSITORY_ROOT = fileURLToPath(new URL("../../", import.meta.url));

/**
 * Whether this module was started as the process entry point.
 *
 * The evaluation package computes this locally because no production package may depend on the tooling tree.
 */
function isEntryModule(moduleUrl: string): boolean {
	const entry = process.argv[1];
	if (entry === undefined) {
		return false;
	}
	try {
		return realpathSync(fileURLToPath(moduleUrl)) === realpathSync(entry);
	} catch {
		return false;
	}
}

async function runHarness(
	harness: EvalHarness,
	modelId: string,
	timeoutMs: number,
	corpus: readonly EvalCase[],
): Promise<HarnessRunOutcome> {
	switch (harness) {
		case EvalHarness.Codex:
			return await runCodexEvaluation({ modelId, timeoutMs, corpus });
		case EvalHarness.Antigravity:
			return await runAntigravityEvaluation({ modelId, timeoutMs, corpus });
		case EvalHarness.Pi:
			return await runPiEvaluation({ modelId, timeoutMs, corpus });
	}
}

async function run(): Promise<void> {
	const parsed = parseEvalArguments(process.argv.slice(2));
	if (parsed.isErr()) {
		process.stderr.write(`${parsed.error.cliIssue}: ${parsed.error.argument}: ${parsed.error.trace.message}\n`);
		process.exitCode = 2;
		return;
	}
	const options = parsed.value;
	const root = REPOSITORY_ROOT;
	const stamp = localDateStamp(new Date());
	let failed = false;
	for (const harness of options.harnesses) {
		const modelId = resolveModelId(options, harness);
		const outcome = await runHarness(harness, modelId, options.timeoutMs, EVAL_CORPUS);
		const report = createEvalReport({
			harness,
			harnessVersion: outcome.harnessVersion,
			modelId: outcome.expectedModelId,
			generatedAt: new Date().toISOString(),
			trials: outcome.trials,
			operationalFailures: outcome.operationalFailures,
		});
		const relativePath = outputFilePath(options, harness, stamp);
		const absolutePath = join(root, relativePath);
		await mkdir(dirname(absolutePath), { recursive: true });
		await writeFile(absolutePath, encodeEvalReport(report), "utf8");
		process.stdout.write(`${formatReportSummary(report)}\nrequested model: ${modelId}\nreport: ${relativePath}\n`);
		if (!reportSucceeded(report)) {
			failed = true;
		}
	}
	process.exitCode = failed ? 1 : 0;
}

if (isEntryModule(import.meta.url)) {
	await run();
}
