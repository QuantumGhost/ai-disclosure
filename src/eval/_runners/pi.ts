import { homedir } from "node:os";
import { join } from "node:path";

import { type EvalCase, EvalCaseCategory } from "../_corpus.ts";
import { proxyEnvironment } from "../_proxy.ts";
import { EvalOperationalIssue, type EvalOperationalRecord, type EvalTrialRecord } from "../_report.ts";
import { failedRunOutcome, type HarnessRunOutcome } from "../_trial.ts";
import { buildHarnessEnvironment, buildPiCommand, parsePiTranscript, pureModelId } from "./_args.ts";
import { executeTrial } from "./_execution.ts";
import {
	createIsolatedRoot,
	detectHarnessVersion,
	detectSystemProxy,
	ensureDirectory,
	REPOSITORY_ROOT,
	removeIsolatedRoot,
	stageCredentialFile,
} from "./_workspace.ts";

const AUTH_FILE = "auth.json";

const MODELS_FILE = "models.json";

const SKILL_PATH = join("skills", "ai-disclosure", "SKILL.md");

const EXTENSION_PATH = join("plugins", "pi", "extension.mjs");

interface PiEvalOptions {
	readonly modelId: string;
	readonly timeoutMs: number;
	readonly corpus: readonly EvalCase[];
}

interface PiEnvironment {
	readonly agentDir: string;
	readonly workspace: string;
	readonly environment: Readonly<Record<string, string>>;
}

/**
 * Stages the developer's Pi credential and model catalog without reading either file.
 *
 * The agent directory is isolated so an evaluation trial cannot read a real session. The credential is symlinked so a
 * provider token refresh writes back to the developer's own file instead of stranding a rotated token in a temporary
 * directory, and neither file is ever opened by the evaluation.
 */
async function stageAgentDirectory(agentDir: string): Promise<boolean> {
	const realAgentDir = join(homedir(), ".pi", "agent");
	await ensureDirectory(agentDir);
	const authStaged = await stageCredentialFile(join(realAgentDir, AUTH_FILE), join(agentDir, AUTH_FILE));
	if (!authStaged) {
		return false;
	}
	await stageCredentialFile(join(realAgentDir, MODELS_FILE), join(agentDir, MODELS_FILE));
	return true;
}

/**
 * Runs one Pi trial: an injected trial loads the extension, a fallback trial loads only the skill.
 */
async function runPiTrial(
	plan: PiEnvironment,
	evalCase: EvalCase,
	options: PiEvalOptions,
): Promise<{ trial: EvalTrialRecord | null; failure: EvalOperationalRecord | null }> {
	const extensionPath = evalCase.category === EvalCaseCategory.Fallback ? null : join(REPOSITORY_ROOT, EXTENSION_PATH);
	const expectedModelId = pureModelId(options.modelId);
	const command = buildPiCommand({
		agentDir: plan.agentDir,
		skillPath: join(REPOSITORY_ROOT, SKILL_PATH),
		extensionPath,
		modelId: options.modelId,
		prompt: evalCase.prompt,
	});
	return await executeTrial({
		process: {
			command: command.command,
			args: command.args,
			cwd: plan.workspace,
			environment: plan.environment,
			timeoutMs: options.timeoutMs,
		},
		evalCase,
		modelId: expectedModelId,
		parseTranscript: parsePiTranscript,
		injectionObserved: (transcript) => transcript.injectionObserved,
	});
}

/**
 * Runs the Pi disclosure evaluation over one corpus.
 *
 * Every trial uses an isolated agent directory, disables discovery, and passes the canonical skill explicitly. An
 * injected trial also loads the committed extension, so the trial measures the extension plus policy rather than an
 * installed environment.
 */
export async function runPiEvaluation(options: PiEvalOptions): Promise<HarnessRunOutcome> {
	const root = await createIsolatedRoot("pi");
	const agentDir = join(root, "agent");
	const workspace = join(root, "workspace");
	const proxy = await detectSystemProxy();
	const environment = buildHarnessEnvironment(process.env, proxyEnvironment(process.env, proxy));
	const version = await detectHarnessVersion("pi", environment);
	const expectedModelId = pureModelId(options.modelId);
	const trials: EvalTrialRecord[] = [];
	const failures: EvalOperationalRecord[] = [];
	try {
		if (!(await stageAgentDirectory(agentDir))) {
			return failedRunOutcome(options.corpus, version, expectedModelId, EvalOperationalIssue.SetupFailed);
		}
		await ensureDirectory(workspace);
		const plan: PiEnvironment = { agentDir, workspace, environment };
		for (const evalCase of options.corpus) {
			const { trial, failure } = await runPiTrial(plan, evalCase, options);
			if (trial !== null) {
				trials.push(trial);
			}
			if (failure !== null) {
				failures.push(failure);
			}
		}
	} finally {
		await removeIsolatedRoot(root);
	}
	return { harnessVersion: version, expectedModelId, trials, operationalFailures: failures };
}
