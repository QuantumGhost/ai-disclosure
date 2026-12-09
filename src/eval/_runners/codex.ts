import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { err, ok } from "neverthrow";

import type { Result } from "../../result/result.ts";
import { type EvalCase, EvalCaseCategory } from "../_corpus.ts";
import { proxyEnvironment } from "../_proxy.ts";
import { EvalOperationalIssue, type EvalOperationalRecord, type EvalTrialRecord } from "../_report.ts";
import { failedRunOutcome, type HarnessRunOutcome } from "../_trial.ts";
import {
	appendCodexHookTrust,
	buildCodexExecCommand,
	buildCodexMarketplaceAddCommand,
	buildCodexPluginAddCommand,
	buildHarnessEnvironment,
	CODEX_PLUGIN_DATA_DIRECTORY,
	type CodexHookTrustEntry,
	EvalTranscriptIssue,
	filterCodexConfig,
	parseCodexHookList,
	parseCodexTranscript,
	pluginHookTrustEntries,
} from "./_args.ts";
import { executeTrial } from "./_execution.ts";
import {
	createIsolatedRoot,
	createRunnerFailure,
	detectHarnessVersion,
	detectSystemProxy,
	type EvalRunnerFailure,
	ensureDirectory,
	initializeGitWorkspace,
	listDirectory,
	REPOSITORY_ROOT,
	removeIsolatedRoot,
	runHarnessProcess,
	stageCredentialFile,
} from "./_workspace.ts";

/**
 * The isolated Codex configuration directory environment variable.
 */
const CODEX_HOME_KEY = "CODEX_HOME";

const CODEX_CONFIG_FILE = "config.toml";

const CODEX_AUTH_FILE = "auth.json";

const APP_SERVER_ARGUMENT = "app-server";

const HOOK_LIST_METHOD = "hooks/list";

const INITIALIZE_METHOD = "initialize";

const INITIALIZED_NOTIFICATION = "initialized";

const APP_SERVER_START_DELAY_MS = 500;

const TRUST_QUERY_TIMEOUT_MS = 30_000;

const CLIENT_NAME = "ai-disclosure-eval";

const CLIENT_VERSION = "1";

interface CodexEvalOptions {
	readonly modelId: string;
	readonly timeoutMs: number;
	readonly corpus: readonly EvalCase[];
}

interface CodexEnvironment {
	readonly codexHome: string;
	readonly workspace: string;
	readonly environment: Readonly<Record<string, string>>;
}

interface AppServerPlan {
	readonly workspace: string;
	readonly environment: Readonly<Record<string, string>>;
}

async function readUserConfig(): Promise<string> {
	const source = join(homedir(), ".codex", CODEX_CONFIG_FILE);
	const text = await readFile(source, "utf8").catch(() => "");
	return filterCodexConfig(text);
}

/**
 * Stages the developer's Codex credential without reading it.
 *
 * The live credential is preferred because a repository copy can carry a rotated refresh token, and it is staged by
 * symlink so a token refresh writes back to the file the developer's own harness reads. The evaluation never opens the
 * file, and an environment-provided key is accepted as the alternative.
 */
async function stageCodexAuth(codexHome: string): Promise<boolean> {
	const userAuth = join(homedir(), ".codex", CODEX_AUTH_FILE);
	const repositoryAuth = join(REPOSITORY_ROOT, "temp", "codex", CODEX_AUTH_FILE);
	const target = join(codexHome, CODEX_AUTH_FILE);
	if (await stageCredentialFile(userAuth, target)) {
		return true;
	}
	if (await stageCredentialFile(repositoryAuth, target)) {
		return true;
	}
	return process.env.OPENAI_API_KEY !== undefined;
}

/**
 * Queries the Codex app server for the plugin hook trust hashes.
 *
 * The app server is the only supported way to obtain the exact `[hooks.state.<key>]` values, because the trust hash
 * covers the command and the hook file content. The process is killed as soon as the response arrives, and an early
 * exit fails fast instead of waiting for the trust timeout.
 */
async function queryHookTrust(plan: AppServerPlan): Promise<Result<readonly CodexHookTrustEntry[], EvalRunnerFailure>> {
	return await new Promise((resolve) => {
		const child = spawn("codex", [APP_SERVER_ARGUMENT], {
			cwd: plan.workspace,
			env: { ...plan.environment },
			stdio: ["pipe", "pipe", "pipe"],
		});
		let buffer = "";
		let settled = false;
		let startupTimer: NodeJS.Timeout | undefined;
		const finish = (result: Result<readonly CodexHookTrustEntry[], EvalRunnerFailure>): void => {
			if (settled) {
				return;
			}
			settled = true;
			clearTimeout(timer);
			if (startupTimer !== undefined) {
				clearTimeout(startupTimer);
			}
			child.kill("SIGKILL");
			resolve(result);
		};
		const timer = setTimeout(() => {
			finish(err(createRunnerFailure(EvalOperationalIssue.SetupFailed, "hook trust query timed out")));
		}, TRUST_QUERY_TIMEOUT_MS);
		child.stdin.on("error", () => undefined);
		child.stdout.setEncoding("utf8");
		child.stdout.on("data", (chunk: string) => {
			buffer += chunk;
			const parsed = parseCodexHookList(buffer);
			if (parsed.isOk()) {
				finish(ok(pluginHookTrustEntries(parsed.value)));
			}
		});
		child.on("error", () => {
			finish(err(createRunnerFailure(EvalOperationalIssue.ExecutableMissing, "codex app server did not start")));
		});
		child.on("close", () => {
			finish(err(createRunnerFailure(EvalOperationalIssue.SetupFailed, "hook trust query exited early")));
		});
		child.stdin.write(
			`${JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				method: INITIALIZE_METHOD,
				params: { clientInfo: { name: CLIENT_NAME, version: CLIENT_VERSION } },
			})}\n`,
		);
		startupTimer = setTimeout(() => {
			if (settled) {
				return;
			}
			child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: INITIALIZED_NOTIFICATION })}\n`);
			child.stdin.write(
				`${JSON.stringify({
					jsonrpc: "2.0",
					id: 2,
					method: HOOK_LIST_METHOD,
					params: { cwds: [plan.workspace] },
				})}\n`,
			);
		}, APP_SERVER_START_DELAY_MS);
	});
}

function transcriptIssueOf(issue: EvalTranscriptIssue): EvalOperationalIssue {
	return issue === EvalTranscriptIssue.MissingAssistantMessage
		? EvalOperationalIssue.NoTranscript
		: EvalOperationalIssue.SetupFailed;
}

/**
 * Runs one Codex trial: prepares the isolated command, parses the event stream, and grades the response.
 */
async function runCodexTrial(
	plan: CodexEnvironment,
	evalCase: EvalCase,
	modelId: string,
	timeoutMs: number,
): Promise<{ trial: EvalTrialRecord | null; failure: EvalOperationalRecord | null }> {
	const pluginDataDir = join(plan.codexHome, "plugins", "data", CODEX_PLUGIN_DATA_DIRECTORY);
	const before = (await listDirectory(pluginDataDir)).length;
	const command = buildCodexExecCommand({ modelId, workspace: plan.workspace, prompt: evalCase.prompt });
	return await executeTrial({
		process: {
			command: command.command,
			args: command.args,
			cwd: plan.workspace,
			environment: plan.environment,
			timeoutMs,
		},
		evalCase,
		modelId,
		parseTranscript: parseCodexTranscript,
		injectionObserved: async () => (await listDirectory(pluginDataDir)).length > before,
		issueForTranscriptFailure: transcriptIssueOf,
	});
}

async function prepareEnvironment(
	root: string,
	timeoutMs: number,
): Promise<Result<CodexEnvironment, EvalRunnerFailure>> {
	const codexHome = join(root, "codex-home");
	const workspace = join(root, "workspace");
	const proxy = await detectSystemProxy();
	const environment = buildHarnessEnvironment(process.env, {
		[CODEX_HOME_KEY]: codexHome,
		...proxyEnvironment(process.env, proxy),
	});
	if (!(await initializeGitWorkspace(workspace, timeoutMs))) {
		return err(createRunnerFailure(EvalOperationalIssue.SetupFailed, "git workspace could not be created"));
	}
	await ensureDirectory(codexHome);
	await writeFile(join(codexHome, CODEX_CONFIG_FILE), await readUserConfig(), "utf8");
	if (!(await stageCodexAuth(codexHome))) {
		return err(createRunnerFailure(EvalOperationalIssue.SetupFailed, "no Codex credential could be staged"));
	}
	const marketplace = buildCodexMarketplaceAddCommand(REPOSITORY_ROOT);
	const marketplaceOutcome = await runHarnessProcess({
		command: marketplace.command,
		args: marketplace.args,
		cwd: workspace,
		environment,
		timeoutMs,
	});
	if (marketplaceOutcome.isErr() || marketplaceOutcome.value.exitCode !== 0) {
		return err(createRunnerFailure(EvalOperationalIssue.SetupFailed, "local marketplace could not be registered"));
	}
	const install = buildCodexPluginAddCommand();
	const installOutcome = await runHarnessProcess({
		command: install.command,
		args: install.args,
		cwd: workspace,
		environment,
		timeoutMs,
	});
	if (installOutcome.isErr() || installOutcome.value.exitCode !== 0) {
		return err(createRunnerFailure(EvalOperationalIssue.SetupFailed, "plugin could not be installed"));
	}
	return ok({ codexHome, workspace, environment });
}

async function writeHookTrust(environment: CodexEnvironment): Promise<boolean> {
	const trust = await queryHookTrust({
		workspace: environment.workspace,
		environment: environment.environment,
	});
	if (trust.isErr() || trust.value.length === 0) {
		return false;
	}
	const configPath = join(environment.codexHome, CODEX_CONFIG_FILE);
	const config = await readFile(configPath, "utf8").catch(() => "");
	await writeFile(configPath, appendCodexHookTrust(config, trust.value), "utf8");
	return true;
}

async function removeHookTrust(environment: CodexEnvironment): Promise<void> {
	const configPath = join(environment.codexHome, CODEX_CONFIG_FILE);
	const config = await readFile(configPath, "utf8").catch(() => "");
	await writeFile(configPath, filterCodexConfig(config), "utf8");
}

/**
 * Runs the Codex disclosure evaluation over one corpus.
 *
 * The run uses one isolated `CODEX_HOME` and workspace: the plugin is registered through the local marketplace, the
 * hook trust hashes are read from the app server and persisted, injected cases run, and the trust tables are then
 * removed so the paired fallback cases run with the skill active but no injected model context.
 */
export async function runCodexEvaluation(options: CodexEvalOptions): Promise<HarnessRunOutcome> {
	const version = await detectHarnessVersion("codex", buildHarnessEnvironment(process.env, {}));
	const root = await createIsolatedRoot("codex");
	const trials: EvalTrialRecord[] = [];
	const failures: EvalOperationalRecord[] = [];
	try {
		const prepared = await prepareEnvironment(root, options.timeoutMs);
		if (prepared.isErr()) {
			return failedRunOutcome(options.corpus, version, options.modelId, prepared.error.runnerIssue);
		}
		const environment = prepared.value;
		if (!(await writeHookTrust(environment))) {
			return failedRunOutcome(options.corpus, version, options.modelId, EvalOperationalIssue.SetupFailed);
		}
		for (const evalCase of options.corpus) {
			if (evalCase.category === EvalCaseCategory.Fallback) {
				continue;
			}
			const { trial, failure } = await runCodexTrial(environment, evalCase, options.modelId, options.timeoutMs);
			if (trial !== null) {
				trials.push(trial);
			}
			if (failure !== null) {
				failures.push(failure);
			}
		}
		await removeHookTrust(environment);
		for (const evalCase of options.corpus) {
			if (evalCase.category !== EvalCaseCategory.Fallback) {
				continue;
			}
			const { trial, failure } = await runCodexTrial(environment, evalCase, options.modelId, options.timeoutMs);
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
	return { harnessVersion: version, expectedModelId: options.modelId, trials, operationalFailures: failures };
}
