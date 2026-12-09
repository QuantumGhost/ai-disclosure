import { homedir } from "node:os";
import { join } from "node:path";

import { type EvalCase, EvalCaseCategory } from "../_corpus.ts";
import { proxyEnvironment } from "../_proxy.ts";
import { EvalOperationalIssue, type EvalOperationalRecord, type EvalTrialRecord } from "../_report.ts";
import { failedRunOutcome, type HarnessRunOutcome } from "../_trial.ts";
import {
	type AntigravityTranscript,
	buildAntigravityCommand,
	buildHarnessEnvironment,
	parseAntigravityTranscript,
} from "./_args.ts";
import { executeTrial } from "./_execution.ts";
import {
	copyDirectory,
	createIsolatedRoot,
	detectHarnessVersion,
	detectSystemProxy,
	ensureDirectory,
	initializeGitWorkspace,
	pathExists,
	REPOSITORY_ROOT,
	removeIsolatedRoot,
	removePath,
	stageCredentialFile,
	stageDirectory,
} from "./_workspace.ts";

const HOME_KEY = "HOME";

const GEMINI_DIRECTORY = ".gemini";

const ANTIGRAVITY_CLI_DIRECTORY = "antigravity-cli";

const LIBRARY_DIRECTORY = "Library";

const KEYCHAINS_DIRECTORY = "Keychains";

const SETTINGS_FILE = "settings.json";

const INSTALLATION_ID_FILE = "installation_id";

const JETSKI_STATE_FILE = "jetski_state.pbtxt";

const HOOKS_FILE = "hooks.json";

const PLUGIN_DIRECTORY = join(".agents", "plugins", "ai-disclosure");

const SCRATCH_DIRECTORY = "scratch";

interface AntigravityEvalOptions {
	readonly modelId: string;
	readonly timeoutMs: number;
	readonly corpus: readonly EvalCase[];
}

interface AntigravityEnvironment {
	readonly home: string;
	readonly activeWorkspace: string;
	readonly fallbackWorkspace: string;
	readonly environment: Readonly<Record<string, string>>;
}

/**
 * Stages the developer's existing Antigravity sign-in into an isolated home.
 *
 * Only the CLI's configuration files and the macOS login keychain are exposed; the evaluation never reads a credential
 * value, and the temporary home is deleted afterwards. The login keychain is linked rather than copied because `agy`
 * resolves its stored token through the keychain that belongs to the real login session.
 */
async function stageAntigravityHome(home: string): Promise<void> {
	const realCli = join(homedir(), GEMINI_DIRECTORY, ANTIGRAVITY_CLI_DIRECTORY);
	const isolatedCli = join(home, GEMINI_DIRECTORY, ANTIGRAVITY_CLI_DIRECTORY);
	await ensureDirectory(isolatedCli);
	for (const file of [SETTINGS_FILE, INSTALLATION_ID_FILE, JETSKI_STATE_FILE]) {
		await stageCredentialFile(join(realCli, file), join(isolatedCli, file));
	}
	const realConfig = join(homedir(), GEMINI_DIRECTORY, "config");
	if (await pathExists(realConfig)) {
		await copyDirectory(realConfig, join(home, GEMINI_DIRECTORY, "config"));
	}
	await ensureDirectory(join(home, LIBRARY_DIRECTORY));
	await stageDirectory(
		join(homedir(), LIBRARY_DIRECTORY, KEYCHAINS_DIRECTORY),
		join(home, LIBRARY_DIRECTORY, KEYCHAINS_DIRECTORY),
	);
}

async function prepareWorkspace(workspace: string, withHooks: boolean, timeoutMs: number): Promise<boolean> {
	const pluginSource = join(REPOSITORY_ROOT, "plugins", "antigravity");
	const pluginTarget = join(workspace, PLUGIN_DIRECTORY);
	await copyDirectory(pluginSource, pluginTarget);
	if (!withHooks) {
		await removePath(join(pluginTarget, HOOKS_FILE));
	}
	return await initializeGitWorkspace(workspace, timeoutMs);
}

async function injectionObserved(home: string, transcript: AntigravityTranscript): Promise<boolean> {
	const brain = join(home, GEMINI_DIRECTORY, ANTIGRAVITY_CLI_DIRECTORY, "brain", transcript.conversationId);
	return await pathExists(join(brain, SCRATCH_DIRECTORY, `${transcript.conversationId}.json`));
}

async function runAntigravityTrial(
	plan: AntigravityEnvironment,
	evalCase: EvalCase,
	options: AntigravityEvalOptions,
): Promise<{ trial: EvalTrialRecord | null; failure: EvalOperationalRecord | null }> {
	const workspace = evalCase.category === EvalCaseCategory.Fallback ? plan.fallbackWorkspace : plan.activeWorkspace;
	const command = buildAntigravityCommand({ modelId: options.modelId, prompt: evalCase.prompt });
	return await executeTrial({
		process: {
			command: command.command,
			args: command.args,
			cwd: workspace,
			environment: plan.environment,
			timeoutMs: options.timeoutMs,
		},
		evalCase,
		modelId: options.modelId,
		parseTranscript: parseAntigravityTranscript,
		injectionObserved: (transcript) => injectionObserved(plan.home, transcript),
	});
}

/**
 * Runs the Antigravity disclosure evaluation over one corpus.
 *
 * The plugin is copied into an isolated workspace's `.agents/plugins/` directory, which the harness discovers without a
 * global install. A fallback trial uses a second workspace whose copy omits `hooks.json`, so the skill stays active
 * while no model context can be injected, and a temporary `HOME` keeps the developer's real configuration untouched.
 */
export async function runAntigravityEvaluation(options: AntigravityEvalOptions): Promise<HarnessRunOutcome> {
	const root = await createIsolatedRoot("antigravity");
	const home = join(root, "home");
	const activeWorkspace = join(root, "workspace-active");
	const fallbackWorkspace = join(root, "workspace-fallback");
	const proxy = await detectSystemProxy();
	const environment = buildHarnessEnvironment(process.env, {
		[HOME_KEY]: home,
		...proxyEnvironment(process.env, proxy),
	});
	const version = await detectHarnessVersion("agy", environment);
	const trials: EvalTrialRecord[] = [];
	const failures: EvalOperationalRecord[] = [];
	try {
		await stageAntigravityHome(home);
		const ready = await prepareWorkspace(activeWorkspace, true, options.timeoutMs);
		const fallbackReady = await prepareWorkspace(fallbackWorkspace, false, options.timeoutMs);
		if (!ready || !fallbackReady) {
			return failedRunOutcome(options.corpus, version, options.modelId, EvalOperationalIssue.SetupFailed);
		}
		const plan: AntigravityEnvironment = { home, activeWorkspace, fallbackWorkspace, environment };
		for (const evalCase of options.corpus) {
			const { trial, failure } = await runAntigravityTrial(plan, evalCase, options);
			if (trial !== null) {
				trials.push(trial);
			}
			if (failure !== null) {
				failures.push(failure);
			}
		}
	} catch {
		return failedRunOutcome(options.corpus, version, options.modelId, EvalOperationalIssue.SetupFailed);
	} finally {
		await removeIsolatedRoot(root);
	}
	return { harnessVersion: version, expectedModelId: options.modelId, trials, operationalFailures: failures };
}
