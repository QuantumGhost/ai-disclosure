import type { Transport } from "@modelcontextprotocol/server";
import { serveStdio, type StdioServerHandle } from "@modelcontextprotocol/server/stdio";

import { createModelContextServer } from "../mcp/server.ts";
import { createLocalModelContextResolver } from "./_model_context.ts";

type StartModelContextServerOptions = {
	transport?: Transport;
	reportUnexpectedError?: (error: Error) => void;
};

export function startModelContextServer(
	options: StartModelContextServerOptions = {},
): StdioServerHandle {
	return serveStdio(
		() =>
			createModelContextServer({
				resolver: createLocalModelContextResolver(),
				includeResource: true,
			}),
		{
			...(options.transport === undefined ? {} : { transport: options.transport }),
			onerror: options.reportUnexpectedError ?? console.error,
		},
	);
}
