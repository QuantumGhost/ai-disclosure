import { realpathSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

/**
 * The repository root, derived from this module's location.
 */
export const REPOSITORY_ROOT = resolve(import.meta.dirname, "..");

/**
 * One committed harness bundle: the adapter entry module and the distribution file it is built into.
 */
interface BundleTarget {
	readonly entryPoint: string;
	readonly outputFile: string;
}

/**
 * The three distribution bundles.
 *
 * Each entry point is a single per-harness module, so no bundle can pull a sibling harness. Every bundle is ESM for
 * Node.js with zero external runtime dependencies.
 */
export const BUNDLE_TARGETS: readonly BundleTarget[] = [
	{
		entryPoint: "src/adapters/codex/cli.ts",
		outputFile: "plugins/codex/hooks/hook.mjs",
	},
	{
		entryPoint: "src/adapters/antigravity/cli.ts",
		outputFile: "plugins/antigravity/hook.mjs",
	},
	{
		entryPoint: "src/adapters/pi/extension.ts",
		outputFile: "plugins/pi/extension.mjs",
	},
];

const BUNDLE_TARGET_PLATFORM = "node";

const BUNDLE_TARGET_NODE_VERSION = "node22";

const BUNDLE_FORMAT = "esm";

/**
 * The single hand-edited disclosure policy.
 */
const CANONICAL_SKILL_PATH = "skills/ai-disclosure/SKILL.md";

/**
 * Every distribution copy generated from the canonical policy.
 */
export const SKILL_COPY_PATHS: readonly string[] = [
	"plugins/codex/skills/ai-disclosure/SKILL.md",
	"plugins/antigravity/skills/ai-disclosure/SKILL.md",
];

interface BuildBundlesOptions {
	/** Directory the bundles' relative output paths are resolved against. */
	readonly outputRoot: string;
}

/**
 * Builds one bundle below the requested output root with reproducible settings.
 *
 * Output is unminified, has no source map and no legal comments, and keeps no names, so the same sources always produce
 * the same bytes and `--check` can compare them directly.
 */
async function buildBundle(target: BundleTarget, options: BuildBundlesOptions): Promise<string> {
	const outfile = join(options.outputRoot, target.outputFile);
	await mkdir(dirname(outfile), { recursive: true });
	await build({
		entryPoints: [join(REPOSITORY_ROOT, target.entryPoint)],
		outfile,
		absWorkingDir: REPOSITORY_ROOT,
		bundle: true,
		format: BUNDLE_FORMAT,
		platform: BUNDLE_TARGET_PLATFORM,
		target: BUNDLE_TARGET_NODE_VERSION,
		charset: "utf8",
		legalComments: "none",
		minify: false,
		sourcemap: false,
		keepNames: false,
		logLevel: "silent",
		packages: "bundle",
	});
	return outfile;
}

/**
 * Builds every committed bundle.
 */
export async function buildBundles(options: BuildBundlesOptions): Promise<readonly string[]> {
	const outputs: string[] = [];
	for (const target of BUNDLE_TARGETS) {
		outputs.push(await buildBundle(target, options));
	}
	return outputs;
}

/**
 * Reads the canonical policy text.
 */
async function readCanonicalSkill(root: string): Promise<string> {
	return await readFile(join(root, CANONICAL_SKILL_PATH), "utf8");
}

/**
 * Copies the canonical policy into every distribution root.
 */
export async function syncSkills(root: string): Promise<readonly string[]> {
	const canonical = await readCanonicalSkill(root);
	const written: string[] = [];
	for (const copyPath of SKILL_COPY_PATHS) {
		const target = join(root, copyPath);
		await mkdir(dirname(target), { recursive: true });
		await writeFile(target, canonical, "utf8");
		written.push(copyPath);
	}
	return written;
}

export interface SkillCopyDrift {
	readonly path: string;
}

/**
 * Reports every distribution copy whose bytes differ from the canonical policy.
 */
async function findSkillCopyDrift(root: string): Promise<readonly SkillCopyDrift[]> {
	const canonical = await readCanonicalSkill(root);
	const drifting: SkillCopyDrift[] = [];
	for (const copyPath of SKILL_COPY_PATHS) {
		let copy: string;
		try {
			copy = await readFile(join(root, copyPath), "utf8");
		} catch {
			drifting.push({ path: copyPath });
			continue;
		}
		if (copy !== canonical) {
			drifting.push({ path: copyPath });
		}
	}
	return drifting;
}

const IMPORT_FROM_PATTERN = /(?:^|\n)\s*(?:import|export)\b[^;]*?\bfrom\s*["']([^"']+)["']/g;

const SIDE_EFFECT_IMPORT_PATTERN = /(?:^|\n)\s*import\s*["']([^"']+)["']/g;

const DYNAMIC_IMPORT_PATTERN = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;

const NODE_BUILTIN_PREFIX = "node:";

/**
 * Lists every module specifier a built bundle imports.
 *
 * The committed bundles are single-file artifacts, so the only permitted specifiers are `node:` built-ins.
 */
export function listBundleImportSpecifiers(source: string): readonly string[] {
	const specifiers: string[] = [];
	for (const pattern of [IMPORT_FROM_PATTERN, SIDE_EFFECT_IMPORT_PATTERN, DYNAMIC_IMPORT_PATTERN]) {
		pattern.lastIndex = 0;
		let match = pattern.exec(source);
		while (match !== null) {
			const specifier = match[1];
			if (specifier !== undefined) {
				specifiers.push(specifier);
			}
			match = pattern.exec(source);
		}
	}
	return specifiers;
}

/**
 * Reports every non-`node:` import specifier in one built bundle.
 */
export function findExternalImports(source: string): readonly string[] {
	return listBundleImportSpecifiers(source).filter((specifier) => !specifier.startsWith(NODE_BUILTIN_PREFIX));
}

/**
 * The closed set of bundle-distribution failures the check reports.
 */
export enum BundleCheckIssue {
	MissingBundle = "missing_bundle",
	DriftedBundle = "drifted_bundle",
	ExternalImport = "external_import",
	SkillCopyDrift = "skill_copy_drift",
}

interface BundleCheckFinding {
	readonly issue: BundleCheckIssue;
	readonly path: string;
	readonly detail: string;
}

/**
 * Rebuilds every bundle into a scratch root and verifies the distribution contract.
 *
 * The committed bundle must exist, must byte-equal the rebuild, and must import only Node built-ins. Every plugin
 * policy copy must byte-equal the canonical policy. Nothing under `root` is written.
 */
export async function checkBundles(
	root: string,
	scratchRoot: string,
	report: (line: string) => void = () => undefined,
): Promise<readonly BundleCheckFinding[]> {
	const findings: BundleCheckFinding[] = [];
	await rm(scratchRoot, { recursive: true, force: true });
	const rebuiltPaths = await buildBundles({ outputRoot: scratchRoot });

	for (const [index, target] of BUNDLE_TARGETS.entries()) {
		const rebuiltPath = rebuiltPaths[index];
		if (rebuiltPath === undefined) {
			findings.push({
				issue: BundleCheckIssue.MissingBundle,
				path: target.outputFile,
				detail: "the build produced no output for this target",
			});
			continue;
		}

		const rebuilt = await readFile(rebuiltPath, "utf8");
		const external = findExternalImports(rebuilt);
		if (external.length > 0) {
			findings.push({
				issue: BundleCheckIssue.ExternalImport,
				path: target.outputFile,
				detail: `external runtime imports: ${external.join(", ")}`,
			});
		}
		report(`${target.outputFile}: ${String(listBundleImportSpecifiers(rebuilt).length)} node: imports`);

		let committed: string;
		try {
			committed = await readFile(join(root, target.outputFile), "utf8");
		} catch {
			findings.push({
				issue: BundleCheckIssue.MissingBundle,
				path: target.outputFile,
				detail: "committed bundle is missing; run pnpm run build",
			});
			continue;
		}
		if (committed !== rebuilt) {
			findings.push({
				issue: BundleCheckIssue.DriftedBundle,
				path: target.outputFile,
				detail: "committed bundle differs from a fresh rebuild; run pnpm run build",
			});
		}
	}

	for (const drift of await findSkillCopyDrift(root)) {
		findings.push({
			issue: BundleCheckIssue.SkillCopyDrift,
			path: drift.path,
			detail: "policy copy differs from the canonical policy; run pnpm run sync:skills",
		});
	}

	return findings;
}

/**
 * Reports whether a module was started as the process entry point.
 *
 * The build exports its logic so a colocated or integration test can import it without running the command, and calls
 * the CLI entry only when it is the module the runtime was asked to execute.
 */
export function isEntryModule(moduleUrl: string): boolean {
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

/**
 * The two output sinks a build command writes to.
 *
 * The sinks are injected so the command dispatch can be exercised in-process by the integration suite instead of only
 * through a child process.
 */
export interface BuildCommandOutput {
	writeOut(line: string): void;
	writeErr(line: string): void;
}

async function synchronizeSkills(output: BuildCommandOutput): Promise<void> {
	const written = await syncSkills(REPOSITORY_ROOT);
	for (const path of written) {
		output.writeOut(`synced ${path}`);
	}
}

async function runBuild(output: BuildCommandOutput): Promise<void> {
	const outputs = await buildBundles({ outputRoot: REPOSITORY_ROOT });
	for (const bundlePath of outputs) {
		output.writeOut(`built ${bundlePath.slice(REPOSITORY_ROOT.length + 1)}`);
	}
	await synchronizeSkills(output);
}

async function runCheck(output: BuildCommandOutput): Promise<number> {
	const scratchRoot = join(REPOSITORY_ROOT, "temp", "bundles");
	const findings = await checkBundles(REPOSITORY_ROOT, scratchRoot, output.writeOut);
	await rm(scratchRoot, { recursive: true, force: true });

	if (findings.length === 0) {
		output.writeOut("bundles and policy copies are current");
		return 0;
	}
	for (const finding of findings) {
		output.writeErr(`${finding.issue}: ${finding.path}: ${finding.detail}`);
	}
	return 1;
}

/**
 * Runs one build-command invocation and returns its exit status.
 *
 * `--check` verifies the committed distribution, `--sync-skills` copies only the policy, and no flag rebuilds every
 * bundle and then synchronizes the policy copies.
 */
export async function runBuildCommand(argv: readonly string[], output: BuildCommandOutput): Promise<number> {
	const flags = new Set(argv);
	if (flags.has("--check")) {
		return await runCheck(output);
	}
	if (flags.has("--sync-skills")) {
		await synchronizeSkills(output);
		return 0;
	}
	for (const flag of flags) {
		if (flag.startsWith("--")) {
			output.writeErr(`unknown option: ${flag}`);
			return 2;
		}
	}
	await runBuild(output);
	return 0;
}

async function run(): Promise<void> {
	process.exitCode = await runBuildCommand(process.argv.slice(2), {
		writeOut: (line) => {
			process.stdout.write(`${line}\n`);
		},
		writeErr: (line) => {
			process.stderr.write(`${line}\n`);
		},
	});
}

if (isEntryModule(import.meta.url)) {
	await run();
}
