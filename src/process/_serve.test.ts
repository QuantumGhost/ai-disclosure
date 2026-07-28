import { assert, assertEquals, assertInstanceOf } from "@std/assert";
import { ok } from "neverthrow";

import { ListenerConfigFailureReason, readSelfHostedListenerConfig } from "./_serve.ts";

Deno.test("self-hosted listener uses stable defaults", () => {
	assertEquals(
		readSelfHostedListenerConfig({ get: () => undefined }),
		ok({
			hostname: "0.0.0.0",
			port: 8000,
		}),
	);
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
		ok({ hostname: "127.0.0.1", port: 9000 }),
	);
});

Deno.test("self-hosted Deno rejects invalid listener ports", () => {
	for (const port of ["invalid", "-1", "65536", "1.5"]) {
		const configResult = readSelfHostedListenerConfig({
			get: (name: string) => name === "PORT" ? port : undefined,
		});
		assert(configResult.isErr());
		assertEquals(configResult.error.reason, ListenerConfigFailureReason.InvalidPort);
		assertInstanceOf(configResult.error.trace, Error);
		assert(typeof configResult.error.trace.stack === "string");
		assertEquals(configResult.error.context, []);
	}
});
