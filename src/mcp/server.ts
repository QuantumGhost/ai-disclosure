import { McpServer, type ServerContext } from "@modelcontextprotocol/server";
import { z } from "zod";

import {
	type ModelContext,
	type ModelContextResolver,
	ModelContextSchema,
} from "../model_context/model_context.ts";
import { parseCodexTurnMetadata } from "./_request_metadata.ts";
import { buildModelContextToolResponse } from "./_tool_response.ts";
import { CURRENT_CODING_AGENT_MODEL_TOOL_NAME, MODEL_CONTEXT_RESOURCE_URI } from "./protocol.ts";

const SERVER_NAME = "ai-disclosure";
const SERVER_VERSION = "0.1.0";
const MODEL_CONTEXT_TOOL_DESCRIPTION =
	"Mandatory for current-turn identity questions: call this tool exactly once before answering whenever the user " +
	"asks directly or indirectly which Codex model, model version, engine, reasoning effort, reasoning level, or " +
	"reasoning intensity is active, including self-referential questions about what you are running as. Also call it " +
	"before producing text that names the model currently handling the request. Never answer those requests from " +
	"self-identification, system context, defaults, configuration, or prior conversation; wait for and use this " +
	"tool's result. It returns only explicitly supplied current-request metadata and may report that the context is " +
	"unavailable. Do not call it for general model documentation, supported-model inventories, repository " +
	"configuration, or reasoning-concept explanations that do not ask for current-turn values.";
const MODEL_CONTEXT_TOOL_ANNOTATIONS = {
	readOnlyHint: true,
	destructiveHint: false,
	openWorldHint: false,
} as const;

type ModelContextServerOptions = {
	resolver: ModelContextResolver;
	includeResource?: boolean;
};

export function createModelContextServer(
	options: ModelContextServerOptions,
): McpServer {
	const includeResource = options.includeResource ?? true;
	const server = new McpServer({
		name: SERVER_NAME,
		version: SERVER_VERSION,
	});

	server.registerTool(
		CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
		{
			title: "Get current coding agent model",
			description: MODEL_CONTEXT_TOOL_DESCRIPTION,
			inputSchema: z.object({}),
			outputSchema: ModelContextSchema,
			annotations: MODEL_CONTEXT_TOOL_ANNOTATIONS,
		},
		async (_arguments, context) =>
			buildModelContextToolResponse(await resolveModelContext(options.resolver, context)),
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
			async (uri: URL, context: ServerContext) => {
				const modelContext = await resolveModelContext(options.resolver, context);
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

function resolveModelContext(
	resolver: ModelContextResolver,
	context: ServerContext,
): Promise<ModelContext> {
	const requestContext = parseCodexTurnMetadata(context.mcpReq._meta) ?? undefined;
	return resolver.resolve(requestContext, context.mcpReq.signal);
}
