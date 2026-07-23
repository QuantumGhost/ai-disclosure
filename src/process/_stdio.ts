import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { createModelContextServer } from "../mcp/server.ts";
import { createLocalModelContextResolver } from "./_model_context.ts";

export async function startModelContextServer(): Promise<void> {
	const server = createModelContextServer({
		resolver: createLocalModelContextResolver(),
		includeResource: true,
	});
	const transport = new StdioServerTransport();
	await server.connect(transport);
}
