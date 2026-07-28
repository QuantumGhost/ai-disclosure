import { assert, assertEquals, assertInstanceOf, assertStringIncludes } from "@std/assert";
import { SignJWT } from "jose";

import serverlessWorker, { startDenoDeployServer } from "../../serverless.ts";
import { HostedConfigIssue, HostedConfigSetting } from "../../src/hosted/deno.ts";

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

Deno.test("Deno Deploy composition returns invalid configuration without starting a listener", () => {
	const serverResult = startDenoDeployServer({
		get(name: string): string | undefined {
			return name === "AUTH_MODE" ? "unsupported" : undefined;
		},
	});

	assert(serverResult.isErr());
	assertEquals(serverResult.error.issue, HostedConfigIssue.InvalidSetting);
	if (serverResult.error.issue === HostedConfigIssue.InvalidSetting) {
		assertEquals(serverResult.error.setting, HostedConfigSetting.AuthMode);
	}
	assertInstanceOf(serverResult.error.trace, Error);
	assert(typeof serverResult.error.trace.stack === "string");
	assertEquals(serverResult.error.context, []);
});

Deno.test("Cloudflare composition fails closed for invalid configuration", async () => {
	const isolatedServerlessModule = await import("../../serverless.ts?invalid-config");
	const response = await isolatedServerlessModule.default.fetch(
		createMcpRequest(),
		{ AUTH_MODE: "unsupported" },
		TEST_EXECUTION_CONTEXT,
	);

	assertEquals(response.status, 500);
	assertEquals(
		await response.text(),
		JSON.stringify({
			jsonrpc: "2.0",
			error: { code: -32000, message: "Internal server error." },
			id: null,
		}),
	);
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
