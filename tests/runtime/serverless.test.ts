import { assertEquals, assertStringIncludes } from "@std/assert";
import { SignJWT } from "jose";

import serverlessWorker from "../../serverless.ts";

const JWT_ISSUER = "https://serverless-issuer.example";
const JWT_SECRET = "serverless-jwt-secret-with-at-least-32-bytes";
const TEST_EXECUTION_CONTEXT = {
	waitUntil(_promise: Promise<void>): void {},
	passThroughOnException(): void {},
};

Deno.test("importing the serverless entrypoint has no listener or process side effect", async () => {
	const output = await new Deno.Command("deno", {
		args: ["eval", 'await import("./serverless.ts"); console.log("imported");'],
		stdout: "piped",
		stderr: "piped",
	}).output();

	assertEquals(output.code, 0, new TextDecoder().decode(output.stderr));
	assertStringIncludes(new TextDecoder().decode(output.stdout), "imported");
});

Deno.test("serverless Cloudflare entrypoint defaults to JWT authentication", async () => {
	const environment = {
		JWT_ISSUER,
		JWT_SECRET,
		MCP_TELEMETRY_ENABLED: "false",
	};
	const token = await new SignJWT({})
		.setProtectedHeader({ alg: "HS256" })
		.setIssuer(JWT_ISSUER)
		.setExpirationTime(Math.floor(Date.now() / 1_000) + 3_600)
		.sign(new TextEncoder().encode(JWT_SECRET));

	const unauthorizedResponse = await serverlessWorker.fetch(
		createMcpRequest(),
		environment,
		TEST_EXECUTION_CONTEXT,
	);
	const acceptedResponse = await serverlessWorker.fetch(
		createMcpRequest(token),
		environment,
		TEST_EXECUTION_CONTEXT,
	);

	assertEquals(unauthorizedResponse.status, 401);
	assertEquals(acceptedResponse.status, 200);
});

function createMcpRequest(token?: string): Request {
	const headers = new Headers({
		accept: "application/json, text/event-stream",
		"content-type": "application/json",
		"mcp-protocol-version": "2025-06-18",
	});
	if (token !== undefined) {
		headers.set("authorization", `Bearer ${token}`);
	}
	return new Request("https://mcp.example/mcp", {
		method: "POST",
		headers,
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "tools/list",
			params: {},
		}),
	});
}
