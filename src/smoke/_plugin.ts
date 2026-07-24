import { z } from "zod";

export const PLUGIN_NAME = "ai-disclosure";
export const MARKETPLACE_NAME = "quantumlab";
export const PRODUCTION_MCP_URL = "https://ai-disclosure.quantumlab.app/mcp";

const CodexPluginAddOutputSchema = z.object({
	installedPath: z.string().trim().min(1),
}).passthrough();

export function buildPluginSmokeCommands(marketplaceRoot: string): [string[], string[]] {
	return [
		[
			"plugin",
			"marketplace",
			"add",
			marketplaceRoot,
			"--json",
		],
		[
			"plugin",
			"add",
			`${PLUGIN_NAME}@${MARKETPLACE_NAME}`,
			"--json",
		],
	];
}

export function createPluginSmokeEnvironment(
	baseEnvironment: Readonly<Record<string, string>>,
	codexHome: string,
): Record<string, string> {
	const environment = { ...baseEnvironment };
	delete environment.MCP_AUTH_TOKEN;
	return {
		...environment,
		CODEX_HOME: codexHome,
		HOME: codexHome,
	};
}

export function parseInstalledPluginPath(stdout: string): string {
	return CodexPluginAddOutputSchema.parse(JSON.parse(stdout)).installedPath;
}
