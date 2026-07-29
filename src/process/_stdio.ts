import { serveStdio } from "@modelcontextprotocol/server/stdio";

import { createModelContextServer } from "../mcp/server.ts";
import { createLocalModelContextResolver } from "./_model_context.ts";

export function startModelContextServer(): Promise<void> {
	serveStdio(() =>
		createModelContextServer({
			resolver: createLocalModelContextResolver(),
			includeResource: true,
		})
	);
	return Promise.resolve();
}
