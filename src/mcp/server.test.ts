import { assertEquals } from "@std/assert";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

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
		assertEquals(ModelContextSchema.parse(JSON.parse(response.contents[0].text ?? "null")), {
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
