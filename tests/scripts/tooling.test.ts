import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	BUNDLE_TARGETS,
	type BuildCommandOutput,
	BundleCheckIssue,
	buildBundles,
	checkBundles,
	findExternalImports,
	isEntryModule,
	REPOSITORY_ROOT,
	runBuildCommand,
	SKILL_COPY_PATHS,
	syncSkills,
} from "../../scripts/build.ts";
import { analyzeModules, readRepositoryModules } from "../../scripts/check/architecture.ts";
import { createTempDirectory, removeDirectory, runCommand } from "../_support.ts";

const TSX_CLI = join(REPOSITORY_ROOT, "node_modules/tsx/dist/cli.mjs");

const CANONICAL_SKILL = "skills/ai-disclosure/SKILL.md";

const temporaryRoots: string[] = [];

async function tempRoot(): Promise<string> {
	const root = await createTempDirectory("ai-disclosure-tooling-");
	temporaryRoots.push(root);
	return root;
}

afterEach(async () => {
	await Promise.all(temporaryRoots.splice(0).map((root) => removeDirectory(root)));
});

async function seedCanonicalSkill(root: string, text: string): Promise<void> {
	const path = join(root, CANONICAL_SKILL);
	await mkdir(join(root, "skills/ai-disclosure"), { recursive: true });
	await writeFile(path, text, "utf8");
}

async function copyDistribution(root: string): Promise<void> {
	await cp(join(REPOSITORY_ROOT, "plugins"), join(root, "plugins"), { recursive: true });
	await cp(join(REPOSITORY_ROOT, "skills"), join(root, "skills"), { recursive: true });
}

describe("bundle build", () => {
	it("builds every committed bundle byte-for-byte", async () => {
		const root = await tempRoot();

		const outputs = await buildBundles({ outputRoot: root });

		expect(outputs).toHaveLength(BUNDLE_TARGETS.length);
		for (const target of BUNDLE_TARGETS) {
			const rebuilt = await readFile(join(root, target.outputFile), "utf8");
			const committed = await readFile(join(REPOSITORY_ROOT, target.outputFile), "utf8");
			expect(rebuilt).toBe(committed);
		}
	});

	it("creates the nested output directories", async () => {
		const root = await tempRoot();

		await buildBundles({ outputRoot: root });

		expect((await stat(join(root, "plugins/codex/hooks/hook.mjs"))).isFile()).toBe(true);
		expect((await stat(join(root, "plugins/pi/extension.mjs"))).isFile()).toBe(true);
	});
});

describe("skill synchronization", () => {
	it("copies the canonical policy into every distribution root", async () => {
		const root = await tempRoot();
		await seedCanonicalSkill(root, "# Policy\n");

		const written = await syncSkills(root);

		expect(written).toEqual(SKILL_COPY_PATHS);
		for (const copyPath of SKILL_COPY_PATHS) {
			expect(await readFile(join(root, copyPath), "utf8")).toBe("# Policy\n");
		}
	});

	it("keeps the real distribution copy byte-identical to the canonical policy", async () => {
		await syncSkills(REPOSITORY_ROOT);

		const canonical = await readFile(join(REPOSITORY_ROOT, CANONICAL_SKILL), "utf8");
		for (const copyPath of SKILL_COPY_PATHS) {
			expect(await readFile(join(REPOSITORY_ROOT, copyPath), "utf8")).toBe(canonical);
		}
	});

	it("rejects a missing canonical policy", async () => {
		const root = await tempRoot();

		await expect(syncSkills(root)).rejects.toThrow();
	});
});

describe("bundle freshness check", () => {
	it("reports no finding for a current distribution", async () => {
		const root = await tempRoot();
		const scratch = await tempRoot();
		await copyDistribution(root);

		const findings = await checkBundles(root, scratch);

		expect(findings).toEqual([]);
	});

	it("reports a drifted committed bundle", async () => {
		const root = await tempRoot();
		const scratch = await tempRoot();
		await copyDistribution(root);
		await writeFile(join(root, BUNDLE_TARGETS[0]?.outputFile ?? ""), "// stale\n", "utf8");

		const findings = await checkBundles(root, scratch);

		expect(findings).toEqual([
			{
				issue: BundleCheckIssue.DriftedBundle,
				path: BUNDLE_TARGETS[0]?.outputFile,
				detail: expect.stringContaining("fresh rebuild"),
			},
		]);
	});

	it("reports a missing committed bundle", async () => {
		const root = await tempRoot();
		const scratch = await tempRoot();
		await copyDistribution(root);
		await rm(join(root, BUNDLE_TARGETS[1]?.outputFile ?? ""), { force: true });

		const findings = await checkBundles(root, scratch);

		expect(findings.map((finding) => [finding.issue, finding.path])).toEqual([
			[BundleCheckIssue.MissingBundle, BUNDLE_TARGETS[1]?.outputFile],
		]);
	});

	it("reports a drifted policy copy", async () => {
		const root = await tempRoot();
		const scratch = await tempRoot();
		await copyDistribution(root);
		await writeFile(join(root, SKILL_COPY_PATHS[0] ?? ""), "# Other\n", "utf8");

		const findings = await checkBundles(root, scratch);

		expect(findings).toEqual([
			{
				issue: BundleCheckIssue.SkillCopyDrift,
				path: SKILL_COPY_PATHS[0],
				detail: expect.stringContaining("sync:skills"),
			},
		]);
	});

	it("streams one progress line per rebuilt bundle", async () => {
		const root = await tempRoot();
		const scratch = await tempRoot();
		await copyDistribution(root);
		const lines: string[] = [];

		await checkBundles(root, scratch, (line) => {
			lines.push(line);
		});

		expect(lines).toHaveLength(BUNDLE_TARGETS.length);
	});

	it("runs the check command against the committed distribution", async () => {
		const recorded = createOutput();

		const status = await runBuildCommand(["--check"], recorded.output);

		expect(status).toBe(0);
		expect(recorded.lines).toContain("bundles and policy copies are current");
	});
});

function createOutput(): { output: BuildCommandOutput; lines: string[]; errors: string[] } {
	const lines: string[] = [];
	const errors: string[] = [];
	return {
		lines,
		errors,
		output: {
			writeOut: (line) => {
				lines.push(line);
			},
			writeErr: (line) => {
				errors.push(line);
			},
		},
	};
}

describe("build command", () => {
	it("rebuilds the bundles and synchronizes the policy copies", async () => {
		const recorded = createOutput();

		const status = await runBuildCommand([], recorded.output);

		expect(status).toBe(0);
		for (const target of BUNDLE_TARGETS) {
			expect(recorded.lines).toContain(`built ${target.outputFile}`);
		}
		for (const copyPath of SKILL_COPY_PATHS) {
			expect(recorded.lines).toContain(`synced ${copyPath}`);
		}
	});

	it("synchronizes only the policy copies", async () => {
		const recorded = createOutput();

		const status = await runBuildCommand(["--sync-skills"], recorded.output);

		expect(status).toBe(0);
		expect(recorded.lines.some((line) => line.startsWith("built "))).toBe(false);
		for (const copyPath of SKILL_COPY_PATHS) {
			expect(recorded.lines).toContain(`synced ${copyPath}`);
		}
	});

	it("rejects an unknown option", async () => {
		const recorded = createOutput();

		const status = await runBuildCommand(["--nope"], recorded.output);

		expect(status).toBe(2);
		expect(recorded.errors).toContain("unknown option: --nope");
	});

	it("runs the committed CLI as a subprocess", () => {
		const result = runCommand(process.execPath, [TSX_CLI, "scripts/build.ts", "--sync-skills"], {
			cwd: REPOSITORY_ROOT,
		});

		expect(result.status).toBe(0);
		expect(result.stdout).toContain("synced ");
	});
});

describe("architecture gate over a real tree", () => {
	it("reads the committed modules and passes", async () => {
		const modules = await readRepositoryModules(REPOSITORY_ROOT);

		expect(modules.length).toBeGreaterThan(0);
		expect(analyzeModules({ modules })).toEqual([]);
		const packageFiles = modules.filter((module) => module.filePath.endsWith("package.json"));
		expect(packageFiles).toEqual([]);
	});

	it("walks a temporary tree, skips node_modules, and ignores declaration files", async () => {
		const root = await tempRoot();
		await mkdir(join(root, "src/core"), { recursive: true });
		await mkdir(join(root, "scripts"), { recursive: true });
		await mkdir(join(root, "node_modules/ignored"), { recursive: true });
		await writeFile(join(root, "src/core/a.ts"), "export const a = 1;\n", "utf8");
		await writeFile(join(root, "scripts/b.ts"), "export const b = 1;\n", "utf8");
		await writeFile(join(root, "src/core/types.d.ts"), "export type T = string;\n", "utf8");
		await writeFile(join(root, "node_modules/ignored/c.ts"), "const c = 1;\n", "utf8");
		await writeFile(join(root, "vitest.config.ts"), "export const config = 1;\n", "utf8");
		await writeFile(join(root, "tsconfig.json"), "{}\n", "utf8");

		const modules = await readRepositoryModules(root);

		expect(modules.map((module) => module.filePath)).toEqual(["scripts/b.ts", "src/core/a.ts", "vitest.config.ts"]);
	});

	it("skips an absent scanned directory and nested build output", async () => {
		const root = await tempRoot();
		await mkdir(join(root, "src/core/temp"), { recursive: true });
		await writeFile(join(root, "src/core/temp/generated.ts"), "export const generated = 1;\n", "utf8");
		await writeFile(join(root, "src/core/kept.ts"), "export const kept = 1;\n", "utf8");

		const modules = await readRepositoryModules(root);

		expect(modules.map((module) => module.filePath)).toEqual(["src/core/kept.ts"]);
	});

	it("reports a violation found in a real temporary tree", async () => {
		const root = await tempRoot();
		await mkdir(join(root, "src/core"), { recursive: true });
		await writeFile(join(root, "src/core/bad.ts"), 'import { readFile } from "node:fs/promises";\n', "utf8");

		const modules = await readRepositoryModules(root);
		const violations = analyzeModules({ modules });

		expect(violations.map((violation) => violation.rule)).toEqual(["core_io_purity"]);
	});

	it("runs the gate as a command and exits zero", () => {
		const result = runCommand(process.execPath, [TSX_CLI, "scripts/check/architecture.ts"], {
			cwd: REPOSITORY_ROOT,
		});

		expect(result.status).toBe(0);
		expect(result.stdout).toContain("modules satisfy the gate");
	});
});

describe("architecture gate fixtures", () => {
	const BIOME_TOKEN = ["biome", "ignore"].join("-");

	const TS_EXPECT_TOKEN = ["@ts", "expect-error"].join("-");

	it("reports every prohibited construct the gate owns", () => {
		const modules = [
			{ filePath: "src/core/constructs.ts", text: "const value: object = {};\n" },
			{ filePath: "src/core/assertion.ts", text: "const value = raw as string;\n" },
			{ filePath: "src/core/unknown_schema.ts", text: "const schema = z.unknown();\n" },
			{ filePath: "src/core/json.ts", text: "const value = JSON.parse(text);\n" },
			{ filePath: "src/core/unknown_param.ts", text: "function parse(value: unknown) {\n\treturn value;\n}\n" },
			{ filePath: "src/core/suppressed.ts", text: `// ${BIOME_TOKEN}: lint/style/noNonNullAssertion\n` },
			{ filePath: "src/core/expected.ts", text: `// ${TS_EXPECT_TOKEN}\n` },
		];

		const violations = analyzeModules({ modules });

		expect(violations.map((violation) => violation.rule).sort()).toEqual([
			"object_type",
			"suppression_comment",
			"suppression_comment",
			"type_assertion",
			"unknown_usage",
			"unvalidated_json",
			"z_unknown_schema",
		]);
	});

	it("accepts the permitted equivalents", () => {
		const modules = [
			{ filePath: "src/core/conforming.ts", text: 'const shape: { readonly id: string } = { id: "a" } as const;\n' },
			{
				filePath: "src/core/validated.ts",
				text: "function parse(value: unknown) {\n\tconst parsed = Schema.parse(JSON.parse(text));\n\tSchema.safeParse(value);\n\treturn parsed;\n}\n",
			},
			{ filePath: "src/core/noop.ts", text: "export const value = 1;\n" },
		];

		expect(analyzeModules({ modules })).toEqual([]);
	});

	it("reports a dependency-direction and a core I/O violation together", () => {
		const modules = [
			{
				filePath: "src/core/impure.ts",
				text: 'import { state } from "../adapters/_state_store.ts";\nconst env = process.env;\n',
			},
			{ filePath: "src/adapters/_state_store.ts", text: "export const state = 1;\n" },
		];

		const violations = analyzeModules({ modules }).filter((violation) => violation.filePath === "src/core/impure.ts");

		expect(violations.map((violation) => violation.rule).sort()).toEqual([
			"core_io_purity",
			"dependency_direction",
			"private_module_boundary",
		]);
	});
});

describe("bundle import scanning", () => {
	it("reports a bare package specifier in a synthetic bundle", () => {
		expect(findExternalImports('import { z } from "zod";\n')).toEqual(["zod"]);
	});

	it("reports a relative specifier in a synthetic bundle", () => {
		expect(findExternalImports('import "./helper.js";\n')).toEqual(["./helper.js"]);
	});
});

describe("entry module detection", () => {
	it("returns false when the module is not the process entry", () => {
		expect(isEntryModule(import.meta.url)).toBe(false);
	});

	it("returns false for a module path that does not exist", () => {
		expect(isEntryModule("file:///nonexistent/module.ts")).toBe(false);
	});
});

describe("repository root layout", () => {
	it("keeps the distribution directories and the canonical policy", async () => {
		const entries = await readdir(REPOSITORY_ROOT);

		expect(entries).toContain("plugins");
		expect(entries).toContain("skills");
		expect(entries).toContain("scripts");
	});
});
