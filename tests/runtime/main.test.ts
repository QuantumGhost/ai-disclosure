import { assertEquals } from "@std/assert";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { CURRENT_CODING_AGENT_MODEL_TOOL_NAME, MODEL_CONTEXT_RESOURCE_URI } from "../../src/mcp/protocol.ts";
import {
	ModelContextSchema,
	ModelContextStatus,
	NO_MODEL_CONTEXT_SOURCE,
} from "../../src/model_context/model_context.ts";

const CLIENT_INFO = {
	name: "ai-disclosure-stdio-integration-test",
	version: "0.1.0",
};

Deno.test("stdio MCP server serves tool and resource through the root entry point", async () => {
	await withStdioClient({
		CODEX_MODEL: "gpt-5-codex",
		CODEX_REASONING_LEVEL: "high",
	}, async (client) => {
		const toolResponse = await client.callTool({
			name: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
			arguments: {},
		});
		assertEquals(toolResponse.structuredContent, {
			status: ModelContextStatus.Known,
			model: "gpt-5-codex",
			reasoningLevel: "high",
			source: "env:CODEX_MODEL",
		});

		const resources = await client.listResources();
		assertEquals(resources.resources.map((resource: { uri: string }) => resource.uri), [
			MODEL_CONTEXT_RESOURCE_URI,
		]);
		const resourceResponse = await client.readResource({ uri: MODEL_CONTEXT_RESOURCE_URI });
		assertEquals(ModelContextSchema.parse(JSON.parse(resourceResponse.contents[0].text ?? "null")), {
			status: ModelContextStatus.Known,
			model: "gpt-5-codex",
			reasoningLevel: "high",
			source: "env:CODEX_MODEL",
		});
	});
});

Deno.test("stdio MCP server reads JSON environment context without guessing reasoning", async () => {
	await withStdioClient({
		CODEX_MODEL_CONTEXT: JSON.stringify({ model: "json-environment-model" }),
	}, async (client) => {
		const response = await client.callTool({
			name: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
			arguments: {},
		});
		assertEquals(response.structuredContent, {
			status: ModelContextStatus.UnknownReasoning,
			model: "json-environment-model",
			reasoningLevel: null,
			source: "env:CODEX_MODEL_CONTEXT",
			reason: "Codex context did not include a reasoning level.",
		});
	});
});

Deno.test("stdio MCP server preserves unavailable fallback semantics", async () => {
	await withStdioClient({}, async (client) => {
		const response = await client.callTool({
			name: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
			arguments: {},
		});
		assertEquals(response.structuredContent, {
			status: ModelContextStatus.Unavailable,
			model: null,
			reasoningLevel: null,
			source: NO_MODEL_CONTEXT_SOURCE,
			reason: "No supported Codex model context source was available.",
		});
	});
});

Deno.test("explicit stdio mode preserves the default startup contract", async () => {
	await withStdioClient({}, async (client) => {
		const response = await client.callTool({
			name: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
			arguments: {},
		});
		assertEquals(response.structuredContent, {
			status: ModelContextStatus.Unavailable,
			model: null,
			reasoningLevel: null,
			source: NO_MODEL_CONTEXT_SOURCE,
			reason: "No supported Codex model context source was available.",
		});
	}, "stdio");
});

Deno.test("stdio MCP server sanitizes malformed JSON environment context", async () => {
	await withStdioClient({
		CODEX_MODEL_CONTEXT: "{malformed-json",
	}, async (client) => {
		const response = await client.callTool({
			name: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
			arguments: {},
		});
		assertEquals(response.structuredContent, {
			status: ModelContextStatus.Unavailable,
			model: null,
			reasoningLevel: null,
			source: "env:CODEX_MODEL_CONTEXT",
			reason: "Codex context JSON could not be parsed.",
		});
	});
});

async function withStdioClient(
	serverEnvironment: Record<string, string>,
	run: (client: Client) => Promise<void>,
	processMode?: "stdio",
): Promise<void> {
	const transport = new StdioClientTransport({
		command: "deno",
		args: ["run", "--allow-env", "--allow-read", "main.ts", ...(processMode === undefined ? [] : [processMode])],
		cwd: Deno.cwd(),
		env: inheritDenoTestEnvironment(serverEnvironment),
		stderr: "pipe",
	});
	const client = new Client(CLIENT_INFO);

	await client.connect(transport);
	try {
		await run(client);
	} finally {
		await client.close();
	}
}

function inheritDenoTestEnvironment(overrides: Record<string, string>): Record<string, string> {
	const environment = { ...overrides };
	for (const name of ["DENO_COVERAGE_DIR", "DENO_DIR", "DENO_FUTURE_CHECK"]) {
		const value = Deno.env.get(name);
		if (value !== undefined) {
			environment[name] = value;
		}
	}
	return environment;
}
