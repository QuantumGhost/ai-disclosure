import { assertEquals } from "@std/assert";
import { z } from "zod";
import * as pluginHelpers from "./_plugin.ts";
import { buildPluginSmokeCommands, createPluginSmokeEnvironment } from "./_plugin.ts";

const PluginHelpersSchema = z.object({
	parseInstalledPluginPath: z.function({ input: [z.string()], output: z.string() }),
});

Deno.test("plugin smoke commands register and install only the repository marketplace", () => {
	assertEquals(buildPluginSmokeCommands("/workspace/ai-disclosure"), [
		[
			"plugin",
			"marketplace",
			"add",
			"/workspace/ai-disclosure",
			"--json",
		],
		[
			"plugin",
			"add",
			"ai-disclosure@quantumlab",
			"--json",
		],
	]);
});

Deno.test("plugin smoke environment isolates Codex state and removes MCP credentials", () => {
	assertEquals(
		createPluginSmokeEnvironment({
			PATH: "/usr/bin",
			CODEX_HOME: "/Users/example/.codex",
			MCP_AUTH_TOKEN: "must-not-propagate",
		}, "/tmp/plugin-smoke-codex"),
		{
			PATH: "/usr/bin",
			CODEX_HOME: "/tmp/plugin-smoke-codex",
			HOME: "/tmp/plugin-smoke-codex",
		},
	);
});

Deno.test("plugin smoke reads the installed path reported by Codex", () => {
	const { parseInstalledPluginPath } = PluginHelpersSchema.parse(pluginHelpers);
	assertEquals(
		parseInstalledPluginPath(JSON.stringify({
			pluginId: "ai-disclosure@quantumlab",
			version: "0.1.0",
			installedPath: "/tmp/plugin-smoke-codex/plugins/cache/quantumlab/ai-disclosure/0.1.0",
		})),
		"/tmp/plugin-smoke-codex/plugins/cache/quantumlab/ai-disclosure/0.1.0",
	);
});
