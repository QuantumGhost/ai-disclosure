import { access, mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { findExternalImports } from "../../scripts/build.ts";
import {
	ANTIGRAVITY_BUNDLE,
	CODEX_BUNDLE,
	createTempDirectory,
	isOnPath,
	PI_BUNDLE,
	REPOSITORY_ROOT,
	removeDirectory,
	runCommand,
} from "../_support.ts";

const MARKETPLACE_PATH = join(REPOSITORY_ROOT, ".agents/plugins/marketplace.json");

const CODEX_MANIFEST_PATH = join(REPOSITORY_ROOT, "plugins/codex/.codex-plugin/plugin.json");

const CODEX_HOOKS_PATH = join(REPOSITORY_ROOT, "plugins/codex/hooks/hooks.json");

const ANTIGRAVITY_MANIFEST_PATH = join(REPOSITORY_ROOT, "plugins/antigravity/plugin.json");

const ANTIGRAVITY_HOOKS_PATH = join(REPOSITORY_ROOT, "plugins/antigravity/hooks.json");

const ROOT_MANIFEST_PATH = join(REPOSITORY_ROOT, "package.json");

const CANONICAL_POLICY_PATH = "skills/ai-disclosure/SKILL.md";

const README_PATH = "README.md";

/**
 * The five fixed model-bearing forms the policy defines: four sentences and the commit trailer.
 */
const MODEL_BEARING_FORMS: readonly string[] = [
	"**AI disclosure**: This PR was primarily drafted with AI using <model>. I have reviewed and edited the final diff, and I am responsible for the content.",
	"**AI disclosure**: This PR was AI-assisted using <model>. I have reviewed the final diff, and I am responsible for the content.",
	"**AI disclosure**: This issue was drafted with AI using <model>. I have reviewed the report, and I am responsible for the content.",
	"**AI disclosure**: This issue was drafted and analyzed with AI using <model>. I have reviewed the analysis, and I am responsible for the content.",
	"Assisted-by: <model>",
];

/**
 * The five model-free forms: the same four sentences with the ` using <model>` fragment removed, and the trailer.
 */
const MODEL_FREE_FORMS: readonly string[] = [
	"**AI disclosure**: This PR was primarily drafted with AI. I have reviewed and edited the final diff, and I am responsible for the content.",
	"**AI disclosure**: This PR was AI-assisted. I have reviewed the final diff, and I am responsible for the content.",
	"**AI disclosure**: This issue was drafted with AI. I have reviewed the report, and I am responsible for the content.",
	"**AI disclosure**: This issue was drafted and analyzed with AI. I have reviewed the analysis, and I am responsible for the content.",
	"Assisted-by: AI",
];

const HARNESS_NAME_PATTERN = /codex|antigravity|\bpi\b|\bagy\b/i;

/**
 * The exact command the Codex plugin registers.
 *
 * Codex runs a plugin hook from the user's active workspace directory and supplies `PLUGIN_ROOT`, so the command must
 * resolve the committed bundle from that variable instead of a path relative to the current working directory.
 */
const CODEX_HOOK_COMMAND = `node "\${PLUGIN_ROOT}/hooks/hook.mjs"`;

const DISCLOSURE_LINE_PATTERN = /^\*\*AI disclosure\*\*:|^Assisted-by:/;

const MarketplaceSchema = z.object({
	name: z.string(),
	plugins: z.array(
		z.object({
			name: z.string(),
			source: z.object({
				source: z.literal("local"),
				path: z.string(),
			}),
			policy: z.object({ installation: z.string() }).optional(),
			category: z.string().optional(),
		}),
	),
});

const CodexPluginManifestSchema = z.object({
	name: z.string(),
	version: z.string(),
	skills: z.string(),
	hooks: z.string(),
});

const CodexHooksSchema = z.object({
	hooks: z.record(
		z.string(),
		z.array(
			z.object({
				hooks: z.array(
					z.object({
						type: z.literal("command"),
						command: z.string(),
					}),
				),
			}),
		),
	),
});

const AntigravityPluginManifestSchema = z.object({
	name: z.string(),
	version: z.string(),
});

const AntigravityHooksSchema = z.record(z.string(), z.record(z.string(), z.array(z.object({ command: z.string() }))));

const RootManifestSchema = z.object({
	name: z.string(),
	engines: z.object({ node: z.string() }),
	pi: z.object({
		extensions: z.array(z.string()),
		skills: z.array(z.string()),
	}),
});

const temporaryRoots: string[] = [];

async function tempRoot(): Promise<string> {
	const root = await createTempDirectory("ai-disclosure-distribution-");
	temporaryRoots.push(root);
	return root;
}

afterEach(async () => {
	await Promise.all(temporaryRoots.splice(0).map((root) => removeDirectory(root)));
});

async function recursiveInventory(relativePath: string): Promise<readonly string[]> {
	const entries = await readdir(join(REPOSITORY_ROOT, relativePath), { recursive: true, withFileTypes: true });
	return entries
		.filter((entry) => entry.isFile())
		.map((entry) => {
			const parentPath = entry.parentPath ?? relativePath;
			return join(parentPath, entry.name).replace(`${REPOSITORY_ROOT}/`, "").replace(`${relativePath}/`, "");
		})
		.sort();
}

function readFileText(relativePath: string): Promise<string> {
	return readFile(join(REPOSITORY_ROOT, relativePath), "utf8");
}

function countOccurrences(text: string, fragment: string): number {
	return text.split(fragment).length - 1;
}

/**
 * Projects every line of a policy or page onto one whitespace-normalized string.
 *
 * The wording assertions must not depend on how a paragraph is wrapped, so each sentence is matched against the text
 * with its line breaks collapsed.
 */
function normalizeWhitespace(text: string): string {
	return text.replace(/\s+/g, " ");
}

/**
 * Lists the disclosure template lines out of a policy document.
 */
function disclosureLines(policy: string): readonly string[] {
	return policy
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => DISCLOSURE_LINE_PATTERN.test(line));
}

describe("Plugin inventories", () => {
	it("ships exactly the Codex plugin files", async () => {
		expect(await recursiveInventory("plugins/codex")).toEqual([
			".codex-plugin/plugin.json",
			"hooks/hook.mjs",
			"hooks/hooks.json",
			"skills/ai-disclosure/SKILL.md",
		]);
	});

	it("ships exactly the Antigravity plugin files", async () => {
		expect(await recursiveInventory("plugins/antigravity")).toEqual([
			"hook.mjs",
			"hooks.json",
			"plugin.json",
			"skills/ai-disclosure/SKILL.md",
		]);
	});

	it("ships exactly the Pi extension file", async () => {
		expect(await recursiveInventory("plugins/pi")).toEqual(["extension.mjs"]);
	});
});

describe("Codex plugin manifests", () => {
	it("declares the skill directory and the hook configuration", async () => {
		const manifest = CodexPluginManifestSchema.parse(
			JSON.parse(await readFileText("plugins/codex/.codex-plugin/plugin.json")),
		);

		expect(manifest.name).toBe("ai-disclosure");
		expect(manifest.skills).toBe("./skills/");
		expect(manifest.hooks).toBe("./hooks/hooks.json");
	});

	it("declares no MCP servers", async () => {
		const text = await readFileText("plugins/codex/.codex-plugin/plugin.json");

		expect(text).not.toContain('"mcpServers"');
	});

	it("registers SessionStart and UserPromptSubmit with the plugin-root hook path", async () => {
		const hooks = CodexHooksSchema.parse(JSON.parse(await readFileText("plugins/codex/hooks/hooks.json")));

		expect(Object.keys(hooks.hooks).sort()).toEqual(["SessionStart", "UserPromptSubmit"]);
		for (const registrations of Object.values(hooks.hooks)) {
			expect(registrations[0]?.hooks[0]).toEqual({
				type: "command",
				command: CODEX_HOOK_COMMAND,
			});
		}
	});

	it("declares both manifest paths that exist on disk", async () => {
		await expect(access(CODEX_MANIFEST_PATH)).resolves.toBeUndefined();
		await expect(access(CODEX_HOOKS_PATH)).resolves.toBeUndefined();
	});
});

describe("Antigravity plugin manifests", () => {
	it("declares the plugin name explicitly", async () => {
		const manifest = AntigravityPluginManifestSchema.parse(
			JSON.parse(await readFileText("plugins/antigravity/plugin.json")),
		);

		expect(manifest.name).toBe("ai-disclosure");
	});

	it("keeps hooks.json at the plugin root with the two registered events", async () => {
		const hooks = AntigravityHooksSchema.parse(JSON.parse(await readFileText("plugins/antigravity/hooks.json")));
		const pluginHooks = hooks["ai-disclosure"];

		expect(pluginHooks).toBeDefined();
		expect(Object.keys(pluginHooks ?? {}).sort()).toEqual(["PreInvocation", "SessionStart"]);
		expect(pluginHooks?.SessionStart?.[0]?.command).toBe("node ./hook.mjs");
		expect(pluginHooks?.PreInvocation?.[0]?.command).toBe("node ./hook.mjs");
	});

	it("declares no MCP servers", async () => {
		const text = await readFileText("plugins/antigravity/plugin.json");

		expect(text).not.toContain('"mcpServers"');
	});

	it("passes the live Antigravity plugin validator", async () => {
		if (!isOnPath("agy")) {
			return;
		}

		const result = runCommand("agy", ["plugin", "validate", "plugins/antigravity", "--strict"], {
			cwd: REPOSITORY_ROOT,
		});

		expect(result.status).toBe(0);
		expect(result.stdout).toContain("Validation passed");
		await expect(access(ANTIGRAVITY_MANIFEST_PATH)).resolves.toBeUndefined();
		await expect(access(ANTIGRAVITY_HOOKS_PATH)).resolves.toBeUndefined();
	});
});

describe("Marketplace entry", () => {
	it("points the local source at the Codex plugin root", async () => {
		const marketplace = MarketplaceSchema.parse(JSON.parse(await readFileText(".agents/plugins/marketplace.json")));

		expect(marketplace.name).toBe("quantumlab");
		expect(marketplace.plugins).toHaveLength(1);
		expect(marketplace.plugins[0]?.name).toBe("ai-disclosure");
		expect(marketplace.plugins[0]?.source).toEqual({ source: "local", path: "./plugins/codex" });
		expect(marketplace.plugins[0]?.policy?.installation).toBe("AVAILABLE");
	});

	it("declares no authentication policy", async () => {
		const text = await readFileText(".agents/plugins/marketplace.json");

		expect(text).not.toContain('"authentication"');
		await expect(access(MARKETPLACE_PATH)).resolves.toBeUndefined();
	});

	it("installs the plugin in an isolated Codex home", async () => {
		if (!isOnPath("codex")) {
			return;
		}
		const home = await tempRoot();
		const codexHome = join(home, ".codex");
		await mkdir(codexHome, { recursive: true });
		const environment = { HOME: home, CODEX_HOME: codexHome };

		const marketplaceResult = runCommand("codex", ["plugin", "marketplace", "add", REPOSITORY_ROOT], {
			env: environment,
			cwd: REPOSITORY_ROOT,
		});
		const pluginResult = runCommand("codex", ["plugin", "add", "ai-disclosure@quantumlab"], {
			env: environment,
			cwd: REPOSITORY_ROOT,
		});

		expect(marketplaceResult.status).toBe(0);
		expect(pluginResult.status).toBe(0);
		expect(`${marketplaceResult.stdout}${marketplaceResult.stderr}`).toContain("Added marketplace `quantumlab`");
		expect(`${pluginResult.stdout}${pluginResult.stderr}`).toContain("Added plugin `ai-disclosure`");
		const installed = await readdir(join(codexHome, "plugins", "cache", "quantumlab", "ai-disclosure"));
		expect(installed.length).toBeGreaterThan(0);
	});
});

describe("Pi and skill distribution", () => {
	it("declares the Pi extension and skill paths in the root manifest", async () => {
		const manifest = RootManifestSchema.parse(JSON.parse(await readFileText("package.json")));

		expect(manifest.name).toBe("ai-disclosure");
		expect(manifest.engines.node).toBe(">=22.19.0");
		expect(manifest.pi.extensions).toEqual(["./plugins/pi/extension.mjs"]);
		expect(manifest.pi.skills).toEqual(["./skills"]);
		await expect(access(join(REPOSITORY_ROOT, "plugins/pi/extension.mjs"))).resolves.toBeUndefined();
		await expect(access(join(REPOSITORY_ROOT, "skills/ai-disclosure/SKILL.md"))).resolves.toBeUndefined();
		await expect(access(ROOT_MANIFEST_PATH)).resolves.toBeUndefined();
	});

	it("keeps every plugin policy copy byte-identical to the canonical policy", async () => {
		const canonical = await readFileText("skills/ai-disclosure/SKILL.md");

		expect(await readFileText("plugins/codex/skills/ai-disclosure/SKILL.md")).toBe(canonical);
		expect(await readFileText("plugins/antigravity/skills/ai-disclosure/SKILL.md")).toBe(canonical);
	});
});

describe("Canonical disclosure policy", () => {
	it("contains no harness name anywhere", async () => {
		const policy = await readFileText(CANONICAL_POLICY_PATH);

		expect(policy).not.toMatch(HARNESS_NAME_PATTERN);
	});

	it("declares every model-bearing fixed form exactly once", async () => {
		const policy = await readFileText(CANONICAL_POLICY_PATH);

		expect(MODEL_BEARING_FORMS).toHaveLength(5);
		for (const form of MODEL_BEARING_FORMS) {
			expect(countOccurrences(policy, form)).toBe(1);
		}
	});

	it("declares every model-free fallback form exactly once", async () => {
		const policy = await readFileText(CANONICAL_POLICY_PATH);

		expect(MODEL_FREE_FORMS).toHaveLength(5);
		for (const form of MODEL_FREE_FORMS) {
			expect(countOccurrences(policy, form)).toBe(1);
		}
	});

	it("emits no harness name in any disclosure template or trailer", async () => {
		const lines = disclosureLines(await readFileText(CANONICAL_POLICY_PATH));

		expect(lines).toHaveLength(MODEL_BEARING_FORMS.length + MODEL_FREE_FORMS.length);
		for (const line of lines) {
			expect(line).not.toMatch(HARNESS_NAME_PATTERN);
			expect(MODEL_BEARING_FORMS.includes(line) || MODEL_FREE_FORMS.includes(line)).toBe(true);
		}
	});

	it("bans emitting a literal placeholder", async () => {
		const normalized = normalizeWhitespace(await readFileText(CANONICAL_POLICY_PATH));

		expect(normalized).toContain("never leave a placeholder such as `<model>` or `{model}` in the text.");
		expect(normalized).toContain("Never emit an empty model value, a guessed model, or a placeholder.");
		for (const form of MODEL_FREE_FORMS) {
			expect(form).not.toContain("<model>");
		}
	});

	it("gates the model-free form on an unavailable or absent block", async () => {
		const normalized = normalizeWhitespace(await readFileText(CANONICAL_POLICY_PATH));

		expect(normalized).toContain("If `model:` is `unavailable`, or the block is absent, use the model-free form.");
		expect(normalized).toContain("Use these only when the block is absent or reports `model: unavailable`.");
	});

	it("forbids substituting the session model when no block names one", async () => {
		const normalized = normalizeWhitespace(await readFileText(CANONICAL_POLICY_PATH));

		expect(normalized).toContain(
			"Never substitute the model from your own identity, the system prompt, or the session, even when asked for the current session's model.",
		);
		expect(normalized).toContain(
			"When a draft names a stale model and no model is reported, remove it instead of guessing a replacement.",
		);
	});

	it("gates every reasoning-level mention on an explicit request", async () => {
		const normalized = normalizeWhitespace(await readFileText(CANONICAL_POLICY_PATH));

		expect(normalized).toContain("do not mention a reasoning level unless the user explicitly asks for it.");
		expect(normalized).toContain("It names the model only; add no tool, vendor, or reasoning level.");
	});
});

describe("README install commands", () => {
	it("documents the Codex marketplace commands", async () => {
		const readme = await readFileText(README_PATH);

		expect(readme).toContain("codex plugin marketplace add QuantumGhost/ai-disclosure");
		expect(readme).toContain("codex plugin add ai-disclosure@quantumlab");
	});

	it("documents the Codex hook-trust prompt", async () => {
		const normalized = normalizeWhitespace(await readFileText(README_PATH));

		expect(normalized).toContain("Codex asks for explicit hook trust before a plugin hook may run.");
		expect(normalized).toContain("Open `/hooks` after installing or updating");
		expect(normalized).toContain("approve the `ai-disclosure` `SessionStart` and `UserPromptSubmit` hooks.");
	});

	it("documents only a directory or a marketplace target for agy plugin install", async () => {
		const readme = await readFileText(README_PATH);
		const installCommands = readme
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line.startsWith("agy plugin install"));

		expect(installCommands.length).toBeGreaterThan(0);
		for (const command of installCommands) {
			expect(command).not.toContain(".zip");
			expect(command).not.toContain("http");
			expect(command).not.toContain("git:");
		}
		expect(installCommands).toContain("agy plugin install ./plugins/antigravity");
		expect(installCommands).toContain("agy plugin install ai-disclosure@<marketplace>");

		const normalized = normalizeWhitespace(readme);
		expect(normalized).toContain(
			"`agy 1.5.26` accepts only a plugin directory or `<plugin>@<marketplace>` for `agy plugin install`.",
		);
		expect(normalized).toContain("A `.zip` file or a repository URL is accepted only by `agy plugin validate`.");
	});

	it("documents the Pi git install command", async () => {
		const readme = await readFileText(README_PATH);

		expect(readme).toContain("pi install git:github.com/QuantumGhost/ai-disclosure");
	});
});

describe("Committed bundles", () => {
	it("imports only Node.js built-ins in every committed bundle", async () => {
		for (const bundle of [CODEX_BUNDLE, ANTIGRAVITY_BUNDLE, PI_BUNDLE]) {
			expect(findExternalImports(await readFileText(bundle))).toEqual([]);
		}
	});
});

describe("Retired components", () => {
	const retiredPaths: readonly string[] = [
		"deno.jsonc",
		"deno.lock",
		"main.ts",
		"serverless.ts",
		"wrangler.jsonc",
		"Dockerfile",
		"deploy",
		"plugins/.mcp.json",
		".github/workflows/deploy-hosted.yml",
	];

	it.each(retiredPaths)("does not ship the retired path %s", async (retiredPath) => {
		await expect(access(join(REPOSITORY_ROOT, retiredPath))).rejects.toThrow();
	});
});
