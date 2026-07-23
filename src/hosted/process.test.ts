import { assertEquals, assertThrows } from "@std/assert";

import { readSelfHostedListenerConfig } from "./process.ts";

Deno.test("self-hosted listener uses stable defaults", () => {
	assertEquals(readSelfHostedListenerConfig({ get: () => undefined }), {
		hostname: "0.0.0.0",
		port: 8000,
	});
});

Deno.test("self-hosted Deno uses explicit listener settings", () => {
	assertEquals(
		readSelfHostedListenerConfig({
			get(name: string): string | undefined {
				return {
					MCP_HOST: "127.0.0.1",
					PORT: "9000",
				}[name];
			},
		}),
		{ hostname: "127.0.0.1", port: 9000 },
	);
});

Deno.test("self-hosted Deno rejects invalid listener ports", () => {
	for (const port of ["invalid", "-1", "65536", "1.5"]) {
		assertThrows(
			() =>
				readSelfHostedListenerConfig({
					get: (name: string) => name === "PORT" ? port : undefined,
				}),
			Error,
			"PORT must be an integer between 0 and 65535.",
		);
	}
});
