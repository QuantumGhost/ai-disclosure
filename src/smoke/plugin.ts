import { join } from "@std/path";
import { z } from "zod";

import { CURRENT_CODING_AGENT_MODEL_TOOL_NAME } from "../mcp/protocol.ts";
import {
	buildPluginSmokeCommands,
	createPluginSmokeEnvironment,
	MARKETPLACE_NAME,
	parseInstalledPluginPath,
	PLUGIN_NAME,
	PRODUCTION_MCP_URL,
} from "./_plugin.ts";

const PluginSmokeConfigSchema = z.object({
	codexBin: z.string().trim().min(1).default("codex"),
	timeoutMs: z.coerce.number().int().positive().default(30_000),
});

const InstalledPluginManifestSchema = z.object({
	name: z.literal(PLUGIN_NAME),
	version: z.string().min(1),
	skills: z.literal("./skills/"),
	mcpServers: z.literal("./.mcp.json"),
}).passthrough();

const InstalledMcpManifestSchema = z.object({
	mcpServers: z.object({
		[PLUGIN_NAME]: z.object({
			type: z.literal("http"),
			url: z.literal(PRODUCTION_MCP_URL),
		}).strict(),
	}).strict(),
}).strict();

if (import.meta.main) {
	const config = PluginSmokeConfigSchema.parse({
		codexBin: Deno.env.get("CODEX_SMOKE_BIN"),
		timeoutMs: Deno.env.get("CODEX_PLUGIN_SMOKE_TIMEOUT_MS"),
	});
	const repositoryRoot = Deno.cwd();
	const temporaryRoot = join(repositoryRoot, "tmp");
	await Deno.mkdir(temporaryRoot, { recursive: true });
	const smokeRoot = await Deno.makeTempDir({
		dir: temporaryRoot,
		prefix: "plugin-smoke-",
	});
	const codexHome = join(smokeRoot, "codex-home");
	await Deno.mkdir(codexHome, { recursive: true });
	const environment = createPluginSmokeEnvironment(Deno.env.toObject(), codexHome);

	try {
		const codexVersion = await runCodexCommand(
			config.codexBin,
			["--version"],
			repositoryRoot,
			environment,
			config.timeoutMs,
		);
		const [addMarketplaceArgs, addPluginArgs] = buildPluginSmokeCommands(repositoryRoot);
		await runCodexCommand(
			config.codexBin,
			addMarketplaceArgs,
			repositoryRoot,
			environment,
			config.timeoutMs,
		);
		const pluginAddOutput = await runCodexCommand(
			config.codexBin,
			addPluginArgs,
			repositoryRoot,
			environment,
			config.timeoutMs,
		);

		const cacheRoot = parseInstalledPluginPath(pluginAddOutput);
		const pluginManifest = InstalledPluginManifestSchema.parse(
			JSON.parse(await Deno.readTextFile(join(cacheRoot, ".codex-plugin", "plugin.json"))),
		);
		const mcpManifest = InstalledMcpManifestSchema.parse(
			JSON.parse(await Deno.readTextFile(join(cacheRoot, ".mcp.json"))),
		);
		const skill = await Deno.readTextFile(join(cacheRoot, "skills", PLUGIN_NAME, "SKILL.md"));
		if (!skill.includes(`\`${CURRENT_CODING_AGENT_MODEL_TOOL_NAME}\``)) {
			throw new Error("Installed skill does not reference the current coding-agent model tool.");
		}

		console.log(JSON.stringify(
			{
				codexVersion: codexVersion.trim(),
				marketplace: MARKETPLACE_NAME,
				plugin: pluginManifest.name,
				pluginVersion: pluginManifest.version,
				mcpUrl: mcpManifest.mcpServers[PLUGIN_NAME].url,
				isolatedHome: "tmp/plugin-smoke-*/codex-home",
			},
			null,
			2,
		));
	} finally {
		await Deno.remove(smokeRoot, { recursive: true });
	}
}

async function runCodexCommand(
	codexBin: string,
	args: string[],
	cwd: string,
	environment: Record<string, string>,
	timeoutMs: number,
): Promise<string> {
	const output = await new Deno.Command(codexBin, {
		args,
		cwd,
		env: environment,
		stdout: "piped",
		stderr: "piped",
		signal: AbortSignal.timeout(timeoutMs),
	}).output();
	const stdout = new TextDecoder().decode(output.stdout);
	if (output.success) {
		return stdout;
	}

	const stderr = new TextDecoder().decode(output.stderr).trim();
	throw new Error(
		`Codex plugin smoke command failed with code ${output.code}: ${stderr || "no stderr output"}`,
	);
}
