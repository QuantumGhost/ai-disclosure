import { assertEquals } from "@std/assert";

import { readDenoHostedServeMode } from "./hosted.ts";

Deno.test("Deno Deploy uses managed serving without reading self-hosted listener settings", () => {
	const mode = readDenoHostedServeMode({
		get(name: string): string | undefined {
			if (name === "DENO_DEPLOYMENT_ID") {
				return "deployment-id";
			}
			if (name === "PORT") {
				return "platform-managed";
			}
			return undefined;
		},
	});

	assertEquals(mode, { kind: "managed" });
});

Deno.test("self-hosted Deno uses explicit listener settings", () => {
	assertEquals(
		readDenoHostedServeMode({
			get(name: string): string | undefined {
				return {
					MCP_HOST: "127.0.0.1",
					PORT: "9000",
				}[name];
			},
		}),
		{
			kind: "self-hosted",
			listener: {
				hostname: "127.0.0.1",
				port: 9000,
			},
		},
	);
});
