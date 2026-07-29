import { assertEquals } from "@std/assert";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";

import { buildModelContextToolResponse } from "./_tool_response.ts";
import { createModelContextServer } from "./server.ts";
import {
	createHostedModelContextResolver,
	type ModelContext,
	ModelContextSchema,
	ModelContextStatus,
} from "../model_context/model_context.ts";
import {
	CODEX_TURN_METADATA_KEY,
	CODEX_TURN_METADATA_SOURCE,
	CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
	MODEL_CONTEXT_RESOURCE_URI,
} from "./protocol.ts";

const EXPECTED_MODEL_CONTEXT_TOOL_DESCRIPTION =
	"Mandatory for current-turn identity questions: call this tool exactly once before answering whenever the user " +
	"asks directly or indirectly which Codex model, model version, engine, reasoning effort, reasoning level, or " +
	"reasoning intensity is active, including self-referential questions about what you are running as. Also call it " +
	"before producing text that names the model currently handling the request. Never answer those requests from " +
	"self-identification, system context, defaults, configuration, or prior conversation; wait for and use this " +
	"tool's result. It returns only explicitly supplied current-request metadata and may report that the context is " +
	"unavailable. Do not call it for general model documentation, supported-model inventories, repository " +
	"configuration, or reasoning-concept explanations that do not ask for current-turn values.";

Deno.test("buildModelContextToolResponse preserves audit fields", () => {
	const modelContext: ModelContext = {
		status: ModelContextStatus.UnknownReasoning,
		model: "gpt-5-codex",
		reasoningLevel: null,
		source: "env:CODEX_MODEL",
		reason: "Codex context did not include a reasoning level.",
	};

	assertEquals(buildModelContextToolResponse(modelContext), {
		content: [
			{
				type: "text",
				text: JSON.stringify(modelContext, null, 2),
			},
		],
		structuredContent: modelContext,
	});
});

Deno.test("shared MCP application publishes the AI Disclosure contract", async () => {
	const server = createModelContextServer({
		resolver: createHostedModelContextResolver(),
		includeResource: false,
	});
	const client = await connectClient(server);

	try {
		assertEquals(client.getServerVersion()?.name, "ai-disclosure");
		const tools = await client.listTools();
		assertEquals(tools.tools.map((tool: { name: string }) => tool.name), [
			"get_current_coding_agent_model",
		]);
		const tool = tools.tools[0];
		if (tool === undefined) {
			throw new Error("Model-context tool metadata is missing.");
		}
		assertEquals(
			{
				name: tool.name,
				title: tool.title,
				description: tool.description,
				inputSchema: tool.inputSchema,
				outputSchema: tool.outputSchema,
				annotations: tool.annotations,
			},
			{
				name: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
				title: "Get current coding agent model",
				description: EXPECTED_MODEL_CONTEXT_TOOL_DESCRIPTION,
				inputSchema: {
					type: "object",
					properties: {},
					$schema: "https://json-schema.org/draft/2020-12/schema",
				},
				outputSchema: {
					type: "object",
					$schema: "https://json-schema.org/draft/2020-12/schema",
					oneOf: [
						{
							type: "object",
							properties: {
								status: { type: "string", const: ModelContextStatus.Known },
								model: { type: "string", minLength: 1 },
								reasoningLevel: { type: "string", minLength: 1 },
								source: { type: "string", minLength: 1 },
							},
							required: ["status", "model", "reasoningLevel", "source"],
							additionalProperties: false,
						},
						{
							type: "object",
							properties: {
								status: { type: "string", const: ModelContextStatus.UnknownReasoning },
								model: { type: "string", minLength: 1 },
								reasoningLevel: { type: "null" },
								source: { type: "string", minLength: 1 },
								reason: { type: "string", minLength: 1 },
							},
							required: ["status", "model", "reasoningLevel", "source", "reason"],
							additionalProperties: false,
						},
						{
							type: "object",
							properties: {
								status: { type: "string", const: ModelContextStatus.Unavailable },
								model: { type: "null" },
								reasoningLevel: { type: "null" },
								source: { type: "string", minLength: 1 },
								reason: { type: "string", minLength: 1 },
							},
							required: ["status", "model", "reasoningLevel", "source", "reason"],
							additionalProperties: false,
						},
					],
				},
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					openWorldHint: false,
				},
			},
		);
	} finally {
		await client.close();
		await server.close();
	}
});

Deno.test("shared MCP application resolves request metadata through the tool contract", async () => {
	const server = createModelContextServer({
		resolver: createHostedModelContextResolver(),
		includeResource: false,
	});
	const client = await connectClient(server);

	try {
		const tools = await client.listTools();
		assertEquals(tools.tools.map((tool: { name: string }) => tool.name), [
			CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
		]);

		const response = await client.callTool({
			name: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
			arguments: {},
			_meta: {
				[CODEX_TURN_METADATA_KEY]: {
					model: "gpt-5.6-sol",
					reasoning_effort: "high",
				},
			},
		});

		assertEquals(response.structuredContent, {
			status: ModelContextStatus.Known,
			model: "gpt-5.6-sol",
			reasoningLevel: "high",
			source: CODEX_TURN_METADATA_SOURCE,
		});
	} finally {
		await client.close();
		await server.close();
	}
});

Deno.test("local MCP application retains the model-context resource", async () => {
	const server = createModelContextServer({
		resolver: {
			resolve(): Promise<ModelContext> {
				return Promise.resolve({
					status: ModelContextStatus.Known,
					model: "local-model",
					reasoningLevel: "medium",
					source: "env:CODEX_MODEL",
				});
			},
		},
		includeResource: true,
	});
	const client = await connectClient(server);

	try {
		assertEquals(client.getServerCapabilities()?.resources !== undefined, true);
		const toolResponse = await client.callTool({
			name: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
			arguments: {},
		});
		assertEquals(toolResponse.structuredContent, {
			status: ModelContextStatus.Known,
			model: "local-model",
			reasoningLevel: "medium",
			source: "env:CODEX_MODEL",
		});

		const resources = await client.listResources();
		assertEquals(resources.resources.map((resource: { uri: string }) => resource.uri), [
			MODEL_CONTEXT_RESOURCE_URI,
		]);

		const response = await client.readResource({ uri: MODEL_CONTEXT_RESOURCE_URI });
		const content = response.contents[0];
		if (content === undefined || !("text" in content)) {
			throw new Error("Model-context text resource is missing.");
		}
		assertEquals(ModelContextSchema.parse(JSON.parse(content.text)), {
			status: ModelContextStatus.Known,
			model: "local-model",
			reasoningLevel: "medium",
			source: "env:CODEX_MODEL",
		});
	} finally {
		await client.close();
		await server.close();
	}
});

Deno.test("hosted MCP application does not advertise local resources", async () => {
	const server = createModelContextServer({
		resolver: createHostedModelContextResolver(),
		includeResource: false,
	});
	const client = await connectClient(server);

	try {
		assertEquals(client.getServerCapabilities()?.resources, undefined);
	} finally {
		await client.close();
		await server.close();
	}
});

async function connectClient(server: ReturnType<typeof createModelContextServer>): Promise<Client> {
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	const client = new Client({
		name: "ai-disclosure-test-client",
		version: "0.1.0",
	});

	await server.connect(serverTransport);
	await client.connect(clientTransport);
	return client;
}
