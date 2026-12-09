import { lstat, readFile, readlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { EvalOperationalIssue } from "../../../src/eval/_report.ts";
import {
	copyDirectory,
	createIsolatedRoot,
	detectHarnessVersion,
	detectSystemProxy,
	ensureDirectory,
	initializeGitWorkspace,
	listDirectory,
	pathExists,
	REPOSITORY_ROOT,
	removeIsolatedRoot,
	removePath,
	runHarnessProcess,
	stageCredentialFile,
	stageDirectory,
} from "../../../src/eval/_runners/_workspace.ts";

const StagedCredentialSchema = z.object({ token: z.string() });

const roots: string[] = [];

async function isolatedRoot(name: string): Promise<string> {
	const root = await createIsolatedRoot(name);
	roots.push(root);
	return root;
}

afterEach(async () => {
	for (const root of roots.splice(0)) {
		await removeIsolatedRoot(root);
	}
});

describe("REPOSITORY_ROOT", () => {
	it("resolves the repository root that holds the committed policy", async () => {
		expect(await pathExists(join(REPOSITORY_ROOT, "skills", "ai-disclosure", "SKILL.md"))).toBe(true);
	});
});

describe("isolated roots", () => {
	it("creates a throwaway root and removes it again", async () => {
		const root = await isolatedRoot("unit");
		expect(await pathExists(root)).toBe(true);
		await removeIsolatedRoot(root);
		expect(await pathExists(root)).toBe(false);
	});

	it("creates nested directories and lists their entries", async () => {
		const root = await isolatedRoot("unit");
		const nested = join(root, "a", "b");
		await ensureDirectory(nested);
		await writeFile(join(nested, "file.txt"), "x", "utf8");
		expect(await listDirectory(nested)).toEqual(["file.txt"]);
		expect(await listDirectory(join(root, "missing"))).toEqual([]);
	});

	it("removes a single file and tolerates a missing one", async () => {
		const root = await isolatedRoot("unit");
		const file = join(root, "file.txt");
		await writeFile(file, "x", "utf8");
		await removePath(file);
		expect(await pathExists(file)).toBe(false);
		await removePath(file);
	});
});

describe("credential and directory staging", () => {
	it("stages a credential by symlink without reading it", async () => {
		const root = await isolatedRoot("unit");
		const source = join(root, "source.json");
		const target = join(root, "target.json");
		await writeFile(source, '{"token":"local-test-value"}', "utf8");

		expect(await stageCredentialFile(source, target)).toBe(true);
		expect(await readlink(target)).toBe(source);
		expect(StagedCredentialSchema.parse(JSON.parse(await readFile(target, "utf8")))).toEqual({
			token: "local-test-value",
		});
	});

	it("falls back to a copy when the target already exists", async () => {
		const root = await isolatedRoot("unit");
		const source = join(root, "source.json");
		const target = join(root, "target.json");
		await writeFile(source, "source", "utf8");
		await writeFile(target, "existing", "utf8");

		expect(await stageCredentialFile(source, target)).toBe(true);
		expect(await readFile(target, "utf8")).toBe("source");
	});

	it("reports a missing credential instead of failing", async () => {
		const root = await isolatedRoot("unit");
		expect(await stageCredentialFile(join(root, "absent.json"), join(root, "target.json"))).toBe(false);
		expect(await stageDirectory(join(root, "absent"), join(root, "target"))).toBe(false);
	});

	it("stages a configuration directory by symlink and by copy", async () => {
		const root = await isolatedRoot("unit");
		const source = join(root, "config-source");
		await ensureDirectory(source);
		await writeFile(join(source, "settings.json"), "{}", "utf8");
		const linked = join(root, "config-linked");
		expect(await stageDirectory(source, linked)).toBe(true);
		expect((await lstat(linked)).isSymbolicLink()).toBe(true);

		const copied = join(root, "config-copied");
		await ensureDirectory(copied);
		expect(await stageDirectory(source, copied)).toBe(true);
		expect(await readFile(join(copied, "settings.json"), "utf8")).toBe("{}");
	});

	it("copies a plugin tree into a workspace", async () => {
		const root = await isolatedRoot("unit");
		const source = join(root, "plugin");
		await ensureDirectory(join(source, "skills"));
		await writeFile(join(source, "hook.mjs"), "export {};\n", "utf8");
		const target = join(root, "workspace", ".agents", "plugins", "ai-disclosure");
		await ensureDirectory(join(root, "workspace", ".agents", "plugins"));
		await copyDirectory(source, target);
		expect(await pathExists(join(target, "hook.mjs"))).toBe(true);
	});
});

describe("initializeGitWorkspace", () => {
	it("creates a repository the harness can treat as a project", async () => {
		const root = await isolatedRoot("unit");
		const workspace = join(root, "workspace");
		expect(await initializeGitWorkspace(workspace, 30_000)).toBe(true);
		expect(await pathExists(join(workspace, ".git"))).toBe(true);
	});
});

describe("runHarnessProcess", () => {
	it("captures stdout and a zero exit status", async () => {
		const outcome = await runHarnessProcess({
			command: process.execPath,
			args: ["-e", "process.stdout.write('hello')"],
			cwd: tmpCwd(),
			environment: {},
			timeoutMs: 30_000,
		});
		expect(outcome.isOk()).toBe(true);
		if (outcome.isOk()) {
			expect(outcome.value.stdout).toBe("hello");
			expect(outcome.value.exitCode).toBe(0);
		}
	});

	it("returns a nonzero exit status as an outcome", async () => {
		const outcome = await runHarnessProcess({
			command: process.execPath,
			args: ["-e", "process.stderr.write('boom'); process.exit(3)"],
			cwd: tmpCwd(),
			environment: {},
			timeoutMs: 30_000,
		});
		expect(outcome.isOk()).toBe(true);
		if (outcome.isOk()) {
			expect(outcome.value.exitCode).toBe(3);
			expect(outcome.value.stderr).toBe("boom");
		}
	});

	it("reports a missing executable as a typed failure", async () => {
		const outcome = await runHarnessProcess({
			command: "ai-disclosure-missing-binary",
			args: [],
			cwd: tmpCwd(),
			environment: {},
			timeoutMs: 30_000,
		});
		expect(outcome.isErr()).toBe(true);
		if (outcome.isErr()) {
			expect(outcome.error.runnerIssue).toBe(EvalOperationalIssue.ExecutableMissing);
		}
	});

	it("kills a command that exceeds the timeout", async () => {
		const outcome = await runHarnessProcess({
			command: process.execPath,
			args: ["-e", "setTimeout(() => {}, 60000)"],
			cwd: tmpCwd(),
			environment: {},
			timeoutMs: 200,
		});
		expect(outcome.isErr()).toBe(true);
		if (outcome.isErr()) {
			expect(outcome.error.runnerIssue).toBe(EvalOperationalIssue.TimedOut);
		}
	});
});

describe("detectHarnessVersion", () => {
	it("reads the numeric version of an installed executable", async () => {
		expect(await detectHarnessVersion(process.execPath, {})).toMatch(/^\d+\.\d+\.\d+$/);
	});

	it("reports unknown for an executable that cannot start", async () => {
		expect(await detectHarnessVersion("ai-disclosure-missing-binary", {})).toBe("unknown");
	});
});

describe("detectSystemProxy", () => {
	it("returns a well-formed proxy state or no settings on this host", async () => {
		const proxy = await detectSystemProxy();
		if (proxy === null) {
			return;
		}
		for (const endpoint of [proxy.httpProxy, proxy.httpsProxy, proxy.socksProxy]) {
			if (endpoint !== null) {
				expect(endpoint).toMatch(/^(https?|socks5):\/\//);
			}
		}
	});
});

function tmpCwd(): string {
	return process.cwd();
}
