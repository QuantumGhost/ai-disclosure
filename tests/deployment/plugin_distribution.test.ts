import { assertEquals, assertStringIncludes } from "@std/assert";
import { isAbsolute, join, relative } from "@std/path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";

import { createHostedModelContextResolver } from "../../src/model_context/model_context.ts";
import { createModelContextServer } from "../../src/mcp/server.ts";

const PLUGIN_NAME = "ai-disclosure";
const MARKETPLACE_NAME = "quantumlab";
const PRODUCTION_MCP_URL = "https://ai-disclosure.quantumlab.app/mcp";
const CURRENT_MODEL_TOOL_NAME = "get_current_coding_agent_model";
const PLUGIN_ROOT = "plugins";
const PLUGIN_MANIFEST_PATH = "plugins/.codex-plugin/plugin.json";
const MCP_MANIFEST_PATH = "plugins/.mcp.json";
const MARKETPLACE_MANIFEST_PATH = ".agents/plugins/marketplace.json";
const CANONICAL_SKILL_PATH = "plugins/skills/ai-disclosure/SKILL.md";
const EXPECTED_PLUGIN_FILES = [
	".codex-plugin/plugin.json",
	".mcp.json",
	"skills/ai-disclosure/SKILL.md",
] as const;

const PluginManifestSchema = z.object({
	name: z.literal(PLUGIN_NAME),
	version: z.string().regex(/^\d+\.\d+\.\d+$/),
	description: z.string().min(1),
	author: z.object({
		name: z.string().min(1),
	}).passthrough(),
	skills: z.literal("./skills/"),
	mcpServers: z.literal("./.mcp.json"),
}).passthrough();

const HostedMcpServerSchema = z.object({
	type: z.literal("http"),
	url: z.literal(PRODUCTION_MCP_URL),
}).strict();

const McpManifestSchema = z.object({
	mcpServers: z.object({
		[PLUGIN_NAME]: HostedMcpServerSchema,
	}).strict(),
}).strict();

const MarketplaceManifestSchema = z.object({
	name: z.literal(MARKETPLACE_NAME),
	interface: z.object({
		displayName: z.string().min(1),
	}).strict(),
	plugins: z.tuple([
		z.object({
			name: z.literal(PLUGIN_NAME),
			source: z.object({
				source: z.literal("local"),
				path: z.literal("./plugins"),
			}).strict(),
			policy: z.object({
				installation: z.literal("AVAILABLE"),
				authentication: z.literal("ON_INSTALL"),
			}).strict(),
			category: z.literal("Developer Tools"),
		}).strict(),
	]),
}).strict();

Deno.test("plugin distribution exposes one canonical skill and valid component references", async () => {
	const pluginManifest = PluginManifestSchema.parse(
		JSON.parse(await readExistingFile(PLUGIN_MANIFEST_PATH)),
	);

	assertEquals(await fileExists(CANONICAL_SKILL_PATH), true);
	assertEquals(await fileExists("SKILL.md"), false);
	assertEquals(resolvePluginComponentPath(pluginManifest.skills), "plugins/skills/");
	assertEquals(await fileExists(resolvePluginComponentPath(pluginManifest.mcpServers)), true);

	const skill = await Deno.readTextFile(CANONICAL_SKILL_PATH);
	assertStringIncludes(skill, `name: ${PLUGIN_NAME}`);
	assertStringIncludes(skill, `\`${CURRENT_MODEL_TOOL_NAME}\``);
	assertStringIncludes(skill, `\`${PLUGIN_NAME}\` MCP server`);
});

Deno.test("plugin root contains only the isolated distribution artifacts", async () => {
	assertEquals(await listRelativeFiles(PLUGIN_ROOT), [...EXPECTED_PLUGIN_FILES]);
});

Deno.test("hosted MCP manifest contains only the stable unauthenticated HTTP endpoint", async () => {
	const mcpManifest = McpManifestSchema.parse(
		JSON.parse(await readExistingFile(MCP_MANIFEST_PATH)),
	);
	const hostedServer = mcpManifest.mcpServers[PLUGIN_NAME];
	const productionUrl = new URL(hostedServer.url);

	assertEquals(productionUrl.hostname, "ai-disclosure.quantumlab.app");
	assertEquals(productionUrl.pathname, "/mcp");
	assertEquals(isProviderHostname(productionUrl.hostname), false);
	assertEquals("command" in hostedServer, false);
	assertEquals("args" in hostedServer, false);
	assertEquals("cwd" in hostedServer, false);
	assertEquals("bearer_token_env_var" in hostedServer, false);
	assertEquals(isAbsolute(hostedServer.url), false);
});

Deno.test("distribution schemas reject local dependencies and provider-specific endpoints", () => {
	const invalidHostedServers = [
		{
			type: "stdio",
			command: "deno",
			args: ["run", "main.ts"],
		},
		{
			type: "http",
			url: PRODUCTION_MCP_URL,
			bearer_token_env_var: "MCP_AUTH_TOKEN",
		},
		{
			type: "http",
			url: "https://ai-disclosure.workers.dev/mcp",
		},
	];
	for (const hostedServer of invalidHostedServers) {
		assertEquals(HostedMcpServerSchema.safeParse(hostedServer).success, false);
	}

	assertEquals(
		PluginManifestSchema.safeParse({
			name: PLUGIN_NAME,
			version: "0.1.0",
			description: "AI disclosure",
			author: { name: "QuantumGhost" },
			skills: "/absolute/path/to/skills",
			mcpServers: "./.mcp.json",
		}).success,
		false,
	);
	assertEquals(
		MarketplaceManifestSchema.safeParse({
			name: MARKETPLACE_NAME,
			interface: { displayName: "QuantumLab" },
			plugins: [{
				name: PLUGIN_NAME,
				source: { source: "local", path: "/absolute/path/to/plugin" },
				policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" },
				category: "Developer Tools",
			}],
		}).success,
		false,
	);
});

Deno.test("marketplace manifest installs the isolated plugin root from a relative source", async () => {
	const marketplaceManifest = MarketplaceManifestSchema.parse(
		JSON.parse(await readExistingFile(MARKETPLACE_MANIFEST_PATH)),
	);
	const pluginEntry = marketplaceManifest.plugins[0];

	assertEquals(pluginEntry.name, PLUGIN_NAME);
	assertEquals(pluginEntry.source.path.startsWith("./"), true);
	assertEquals(isAbsolute(pluginEntry.source.path), false);
	assertEquals(join(".", pluginEntry.source.path), PLUGIN_ROOT);
});

Deno.test("plugin MCP name matches the initialized server and exact tool contract", async () => {
	const mcpManifest = McpManifestSchema.parse(
		JSON.parse(await readExistingFile(MCP_MANIFEST_PATH)),
	);
	const manifestServerNames = Object.keys(mcpManifest.mcpServers);
	const server = createModelContextServer({
		resolver: createHostedModelContextResolver(),
		includeResource: false,
	});
	const client = await connectClient(server);

	try {
		assertEquals(manifestServerNames, [PLUGIN_NAME]);
		assertEquals(client.getServerVersion()?.name, manifestServerNames[0]);
		const tools = await client.listTools();
		assertEquals(tools.tools.map((tool: { name: string }) => tool.name), [CURRENT_MODEL_TOOL_NAME]);
	} finally {
		await client.close();
		await server.close();
	}
});

function resolvePluginComponentPath(relativePath: string): string {
	if (!relativePath.startsWith("./") || isAbsolute(relativePath)) {
		throw new Error(`Plugin path must be relative to the plugin root: ${relativePath}`);
	}
	return join(PLUGIN_ROOT, relativePath);
}

function isProviderHostname(hostname: string): boolean {
	return ["workers.dev", "deno.net", "deno.dev"].some((suffix) =>
		hostname === suffix || hostname.endsWith(`.${suffix}`)
	);
}

async function fileExists(path: string): Promise<boolean> {
	try {
		return (await Deno.stat(path)).isFile;
	} catch (error) {
		if (error instanceof Deno.errors.NotFound) {
			return false;
		}
		throw error;
	}
}

async function listRelativeFiles(root: string, directory = root): Promise<string[]> {
	const files: string[] = [];
	for await (const entry of Deno.readDir(directory)) {
		const path = join(directory, entry.name);
		if (entry.isDirectory) {
			files.push(...await listRelativeFiles(root, path));
			continue;
		}
		if (entry.isFile) {
			files.push(relative(root, path));
		}
	}
	return files.sort();
}

async function readExistingFile(path: string): Promise<string> {
	assertEquals(await fileExists(path), true, `${path} must exist.`);
	return await Deno.readTextFile(path);
}

async function connectClient(server: ReturnType<typeof createModelContextServer>): Promise<Client> {
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	const client = new Client({
		name: "ai-disclosure-plugin-test-client",
		version: "0.1.0",
	});

	await server.connect(serverTransport);
	await client.connect(clientTransport);
	return client;
}
