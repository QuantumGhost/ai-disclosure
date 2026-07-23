import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { createLocalModelContextResolver, type ModelContext, type ModelContextResolver } from "./context.ts";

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

type ModelContextRequestExtra = {
	_meta?: Record<string, unknown>;
	signal?: AbortSignal;
};

export type ModelContextServerOptions = {
	resolver?: ModelContextResolver;
	includeResource?: boolean;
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

export function createModelContextServer(
	options: ModelContextServerOptions = {},
): McpServer {
	const resolver = options.resolver ?? createLocalModelContextResolver();
	const includeResource = options.includeResource ?? true;
	const server = new McpServer({
		name: SERVER_NAME,
		version: SERVER_VERSION,
	});

	server.registerTool(
		MODEL_CONTEXT_TOOL_NAME,
		{
			title: "Get coding agent model context",
			description: "Returns the Codex model and reasoning level explicitly supplied for the current request.",
			inputSchema: {},
		},
		async (_arguments: Record<string, never>, extra: ModelContextRequestExtra) =>
			buildModelContextToolResponse(await resolver.resolve(extra._meta, extra.signal)),
	);

	if (includeResource) {
		server.registerResource(
			"coding_agent_model_context",
			MODEL_CONTEXT_RESOURCE_URI,
			{
				title: "Coding agent model context",
				description: "Read-only view of the Codex model and reasoning level visible to the local MCP server.",
				mimeType: "application/json",
			},
			async (uri: URL, extra: ModelContextRequestExtra) => {
				const modelContext = await resolver.resolve(extra._meta, extra.signal);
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
	}

	return server;
}
