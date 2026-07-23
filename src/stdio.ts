import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { createLocalModelContextResolver } from "./context.ts";
import { createModelContextServer } from "./server.ts";

export async function startModelContextServer(): Promise<void> {
	const server = createModelContextServer({
		resolver: createLocalModelContextResolver(),
		includeResource: true,
	});
	const transport = new StdioServerTransport();
	await server.connect(transport);
}
