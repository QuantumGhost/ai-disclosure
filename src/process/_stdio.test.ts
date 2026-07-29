import { assertEquals, assertStrictEquals } from "@std/assert";
import type { JSONRPCMessage, Transport } from "@modelcontextprotocol/server";

import { startModelContextServer } from "./_stdio.ts";

Deno.test("stdio server reports asynchronous transport lifecycle failures", async () => {
	const startupError = new Error("test stdio startup failure");
	const closeError = new Error("test stdio close failure");
	const reportedErrors: Error[] = [];
	const transport = new FailingLifecycleTransport(startupError, closeError);

	const handle = startModelContextServer({
		transport,
		reportUnexpectedError(error): void {
			reportedErrors.push(error);
		},
	});
	await handle.close();

	assertEquals(reportedErrors.length, 2);
	assertStrictEquals(reportedErrors[0], startupError);
	assertStrictEquals(reportedErrors[1], closeError);
});

class FailingLifecycleTransport implements Transport {
	onclose?: () => void;
	onerror?: (error: Error) => void;
	onmessage?: (message: JSONRPCMessage) => void;

	constructor(
		private readonly startupError: Error,
		private readonly closeError: Error,
	) {}

	start(): Promise<void> {
		return Promise.reject(this.startupError);
	}

	send(_message: JSONRPCMessage): Promise<void> {
		return Promise.resolve();
	}

	close(): Promise<void> {
		return Promise.reject(this.closeError);
	}
}
