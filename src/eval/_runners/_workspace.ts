import { spawn } from "node:child_process";
import { access, copyFile, cp, mkdir, mkdtemp, readdir, rm, symlink } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { err, ok } from "neverthrow";

import { createErrorContext, type ErrorContext, type Result } from "../../result/result.ts";
import { parseScutilProxy, type SystemProxySettings } from "../_proxy.ts";
import { EvalOperationalIssue } from "../_report.ts";
import { buildHarnessEnvironment, parseHarnessVersion } from "./_args.ts";

/**
 * The repository root every runner resolves plugin, skill, and report paths against.
 *
 * The path is derived from this module's own URL so the evaluation never depends on the process working directory and
 * never imports the tooling tree.
 */
export const REPOSITORY_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/**
 * The prefix every isolated evaluation root carries.
 */
const ROOT_PREFIX = "ai-disclosure-eval";

const EXECUTABLE_MISSING_CODE = "ENOENT";

const GIT_INIT_ARGUMENTS: readonly string[] = ["init", "-q", "."];

const GIT_COMMAND = "git";

/**
 * One child-process invocation of a harness CLI.
 */
export interface HarnessProcessPlan {
	readonly command: string;
	readonly args: readonly string[];
	readonly cwd: string;
	readonly environment: Readonly<Record<string, string>>;
	readonly timeoutMs: number;
}

/**
 * The captured result of a harness CLI invocation.
 *
 * The runner keeps both streams in memory only, so no harness output is ever printed or persisted verbatim.
 */
interface HarnessProcessOutcome {
	readonly stdout: string;
	readonly stderr: string;
	readonly exitCode: number | null;
}

/**
 * The closed failure a runner reports when a trial could not be observed.
 */
export interface EvalRunnerFailure extends ErrorContext {
	readonly runnerIssue: EvalOperationalIssue;
}

/**
 * Creates one operational failure with a static, sanitized label.
 */
export function createRunnerFailure(issue: EvalOperationalIssue, label: string): EvalRunnerFailure {
	return {
		runnerIssue: issue,
		...createErrorContext(new Error(`ai-disclosure eval: ${label}`), ["eval_runner"]),
	};
}

/**
 * Whether a spawned command failed because the executable does not exist on `PATH`.
 */
function isMissingExecutable(error: Error): boolean {
	return error.message.includes(EXECUTABLE_MISSING_CODE);
}

/**
 * Runs one harness CLI with a hard timeout and captured output.
 *
 * A missing executable and a timeout are reported as typed operational failures; a nonzero exit status is returned as
 * an outcome because the harness may have produced a complete transcript before failing.
 */
export async function runHarnessProcess(
	plan: HarnessProcessPlan,
): Promise<Result<HarnessProcessOutcome, EvalRunnerFailure>> {
	return await new Promise((resolve) => {
		let stdout = "";
		let stderr = "";
		let settled = false;
		const child = spawn(plan.command, [...plan.args], {
			cwd: plan.cwd,
			env: { ...plan.environment },
			stdio: ["ignore", "pipe", "pipe"],
		});
		const finish = (result: Result<HarnessProcessOutcome, EvalRunnerFailure>): void => {
			if (settled) {
				return;
			}
			settled = true;
			clearTimeout(timer);
			resolve(result);
		};
		const timer = setTimeout(() => {
			child.kill("SIGKILL");
			finish(err(createRunnerFailure(EvalOperationalIssue.TimedOut, "harness command timed out")));
		}, plan.timeoutMs);
		child.stdout.setEncoding("utf8");
		child.stdout.on("data", (chunk: string) => {
			stdout += chunk;
		});
		child.stderr.setEncoding("utf8");
		child.stderr.on("data", (chunk: string) => {
			stderr += chunk;
		});
		child.on("error", (error: Error) => {
			finish(
				err(
					createRunnerFailure(
						isMissingExecutable(error) ? EvalOperationalIssue.ExecutableMissing : EvalOperationalIssue.SetupFailed,
						"harness command could not start",
					),
				),
			);
		});
		child.on("close", (code: number | null) => {
			finish(ok({ stdout, stderr, exitCode: code }));
		});
	});
}

/**
 * Creates one throwaway root under the operating-system temporary directory.
 */
export async function createIsolatedRoot(name: string): Promise<string> {
	return await mkdtemp(join(tmpdir(), `${ROOT_PREFIX}-${name}-`));
}

/**
 * Creates a directory and every missing parent.
 */
export async function ensureDirectory(path: string): Promise<void> {
	await mkdir(path, { recursive: true });
}

/**
 * Removes an isolated root and everything inside it.
 *
 * Cleanup is best effort: a failure to delete scratch space must never turn a completed trial into a reported
 * failure, and the operating system reclaims its own temporary directory anyway.
 */
export async function removeIsolatedRoot(path: string): Promise<void> {
	await rm(path, { recursive: true, force: true }).catch(() => undefined);
}

/**
 * Whether a path exists, checked without reading its contents.
 *
 * Every credential staging decision goes through this probe, so the evaluation never opens an auth file.
 */
export async function pathExists(path: string): Promise<boolean> {
	return await access(path)
		.then(() => true)
		.catch(() => false);
}

/**
 * Stages a harness credential file inside an isolated root by symlink, falling back to a byte copy.
 *
 * The file is never opened for reading by the evaluation: `symlink` and `copyFile` both move it without exposing its
 * contents to this process. Returns false when the source does not exist, so a runner can fall back to an environment
 * key or report an operational failure.
 */
export async function stageCredentialFile(source: string, target: string): Promise<boolean> {
	if (!(await pathExists(source))) {
		return false;
	}
	try {
		await symlink(source, target);
		return true;
	} catch {
		await copyFile(source, target);
		return true;
	}
}

/**
 * Stages a harness configuration directory inside an isolated root by symlink, falling back to a recursive copy.
 */
export async function stageDirectory(source: string, target: string): Promise<boolean> {
	if (!(await pathExists(source))) {
		return false;
	}
	try {
		await symlink(source, target, "dir");
		return true;
	} catch {
		await cp(source, target, { recursive: true, verbatimSymlinks: true });
		return true;
	}
}

/**
 * Initializes a throwaway Git repository so a harness sees an ordinary project root.
 */
export async function initializeGitWorkspace(workspace: string, timeoutMs: number): Promise<boolean> {
	await ensureDirectory(workspace);
	const outcome = await runHarnessProcess({
		command: GIT_COMMAND,
		args: GIT_INIT_ARGUMENTS,
		cwd: workspace,
		environment: buildHarnessEnvironment(process.env, {}),
		timeoutMs,
	});
	return outcome.isOk() && outcome.value.exitCode === 0;
}

/**
 * Lists a directory's entry names, or an empty list when it does not exist.
 */
export async function listDirectory(path: string): Promise<readonly string[]> {
	return await readdir(path).catch(() => []);
}

const VERSION_ARGUMENT = "--version";

const VERSION_QUERY_TIMEOUT_MS = 30_000;

const SCUTIL_COMMAND = "scutil";

const SCUTIL_PROXY_ARGUMENTS: readonly string[] = ["--proxy"];

const DARWIN_PLATFORM = "darwin";

const PROXY_QUERY_TIMEOUT_MS = 5000;

/**
 * Reads the macOS system proxy configuration.
 *
 * On any other platform, or when `scutil` is unavailable or slow, the empty proxy state is returned: a trial must not
 * fail because the developer's machine exposes no proxy.
 */
export async function detectSystemProxy(): Promise<SystemProxySettings | null> {
	if (process.platform !== DARWIN_PLATFORM) {
		return null;
	}
	const outcome = await runHarnessProcess({
		command: SCUTIL_COMMAND,
		args: SCUTIL_PROXY_ARGUMENTS,
		cwd: tmpdir(),
		environment: buildHarnessEnvironment(process.env, {}),
		timeoutMs: PROXY_QUERY_TIMEOUT_MS,
	});
	if (outcome.isErr() || outcome.value.exitCode !== 0) {
		return null;
	}
	return parseScutilProxy(outcome.value.stdout);
}

/**
 * Reads the semantic version of one harness CLI.
 *
 * A harness that is not installed, or that prints no version, reports `unknown` instead of failing the run.
 */
export async function detectHarnessVersion(
	command: string,
	environment: Readonly<Record<string, string>>,
): Promise<string> {
	const outcome = await runHarnessProcess({
		command,
		args: [VERSION_ARGUMENT],
		cwd: homedir(),
		environment,
		timeoutMs: VERSION_QUERY_TIMEOUT_MS,
	});
	return outcome.isOk() ? parseHarnessVersion(outcome.value.stdout) : "unknown";
}

/**
 * Copies a directory tree into an isolated root.
 *
 * A copy is used instead of a symlink when the harness must be free to write inside the tree without touching the
 * developer's checkout.
 */
export async function copyDirectory(source: string, target: string): Promise<void> {
	await cp(source, target, { recursive: true, verbatimSymlinks: true });
}

/**
 * Removes a single file inside an isolated root when it exists.
 */
export async function removePath(path: string): Promise<void> {
	await rm(path, { force: true }).catch(() => undefined);
}
