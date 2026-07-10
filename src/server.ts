import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { getCodingAgentModelContext, type ModelContext } from "./context.ts";

export const SERVER_NAME = "coding-agent-model-context";
export const SERVER_VERSION = "0.1.0";
export const MODEL_CONTEXT_TOOL_NAME = "get_coding_agent_model_context";
export const MODEL_CONTEXT_RESOURCE_URI = "context://coding-agent/model";

type ToolTextContent = {
	type: "text";
	text: string;
};

type ModelContextToolResponse = {
	content: ToolTextContent[];
	structuredContent: ModelContext;
};

export function buildModelContextToolResponse(
	modelContext: ModelContext,
): ModelContextToolResponse {
	return {
		content: [
			{
				type: "text",
				text: JSON.stringify(modelContext, null, 2),
			},
		],
		structuredContent: modelContext,
	};
}

export function createModelContextServer(): McpServer {
	const server = new McpServer({
		name: SERVER_NAME,
		version: SERVER_VERSION,
	});

	server.registerTool(
		MODEL_CONTEXT_TOOL_NAME,
		{
			title: "Get coding agent model context",
			description:
				"Returns the Codex model and reasoning level visible to this MCP server process.",
			inputSchema: {},
		},
		async () => buildModelContextToolResponse(await getCodingAgentModelContext()),
	);

	server.registerResource(
		"coding_agent_model_context",
		MODEL_CONTEXT_RESOURCE_URI,
		{
			title: "Coding agent model context",
			description:
				"Read-only view of the Codex model and reasoning level visible to this MCP server process.",
			mimeType: "application/json",
		},
		async (uri: URL) => {
			const modelContext = await getCodingAgentModelContext();
			return {
				contents: [
					{
						uri: uri.href,
						mimeType: "application/json",
						text: JSON.stringify(modelContext, null, 2),
					},
				],
			};
		},
	);

	return server;
}

export async function startModelContextServer(): Promise<void> {
	const server = createModelContextServer();
	const transport = new StdioServerTransport();
	await server.connect(transport);
}
