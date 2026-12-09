import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";

/**
 * The repository root, derived from this module's location under `tests/`.
 */
export const REPOSITORY_ROOT = resolve(import.meta.dirname, "..");

/**
 * The committed bundle paths the integration suite executes black-box.
 */
export const CODEX_BUNDLE = "plugins/codex/hooks/hook.mjs";

export const ANTIGRAVITY_BUNDLE = "plugins/antigravity/hook.mjs";

export const PI_BUNDLE = "plugins/pi/extension.mjs";

/**
 * The schema of the Codex injection envelope.
 */
export const CodexEnvelopeSchema = z.object({
	hookSpecificOutput: z.object({
		hookEventName: z.string(),
		additionalContext: z.string(),
	}),
});

export type CodexEnvelope = z.infer<typeof CodexEnvelopeSchema>;

/**
 * The schema of the Antigravity injection envelope.
 */
export const AntigravityEnvelopeSchema = z.object({
	injectSteps: z.array(
		z.object({
			systemMessage: z.object({
				systemMessage: z.string(),
			}),
		}),
	),
});

export type AntigravityEnvelope = z.infer<typeof AntigravityEnvelopeSchema>;

export function parseCodexEnvelope(stdout: string): CodexEnvelope {
	return CodexEnvelopeSchema.parse(JSON.parse(stdout));
}

export function parseAntigravityEnvelope(stdout: string): AntigravityEnvelope {
	return AntigravityEnvelopeSchema.parse(JSON.parse(stdout));
}

export interface ProcessResult {
	readonly status: number | null;
	readonly stdout: string;
	readonly stderr: string;
}

export interface RunOptions {
	readonly stdin?: string;
	readonly env?: Readonly<Record<string, string | undefined>>;
	readonly cwd?: string;
}

/**
 * Runs one Node.js module as a real subprocess with an explicit environment.
 *
 * An environment entry whose value is `undefined` removes that variable from the child instead of inheriting the
 * parent's value.
 */
export function runModule(modulePath: string, options: RunOptions = {}): ProcessResult {
	const environment: NodeJS.ProcessEnv = { ...process.env };
	for (const [name, value] of Object.entries(options.env ?? {})) {
		if (value === undefined) {
			delete environment[name];
		} else {
			environment[name] = value;
		}
	}
	const result = spawnSync(process.execPath, [modulePath], {
		input: options.stdin ?? "",
		env: environment,
		cwd: options.cwd,
		encoding: "utf8",
		maxBuffer: 16 * 1024 * 1024,
	});
	return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/**
 * Runs one executable with arguments and an explicit environment.
 */
export function runCommand(command: string, args: readonly string[], options: RunOptions = {}): ProcessResult {
	const environment: NodeJS.ProcessEnv = { ...process.env };
	for (const [name, value] of Object.entries(options.env ?? {})) {
		if (value === undefined) {
			delete environment[name];
		} else {
			environment[name] = value;
		}
	}
	const result = spawnSync(command, [...args], {
		input: options.stdin ?? "",
		env: environment,
		cwd: options.cwd,
		encoding: "utf8",
		maxBuffer: 16 * 1024 * 1024,
	});
	return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/**
 * Creates an isolated temporary directory for one integration test.
 */
export function createTempDirectory(prefix = "ai-disclosure-test-"): Promise<string> {
	return mkdtemp(join(tmpdir(), prefix));
}

/**
 * Removes a temporary directory tree without failing when it is already gone.
 */
export function removeDirectory(path: string): Promise<void> {
	return rm(path, { recursive: true, force: true });
}

/**
 * Reports whether an executable is available on `PATH`.
 */
export function isOnPath(binary: string): boolean {
	const result = spawnSync("which", [binary], { encoding: "utf8" });
	return result.status === 0;
}
