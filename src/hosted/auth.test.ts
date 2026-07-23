import { assertEquals, assertRejects } from "@std/assert";
import { SignJWT } from "jose";

import { AuthenticationRequiredError, createAuthenticationMiddleware, JwtAlgorithm } from "./_auth.ts";
import { AuthMode, parseHostedRuntimeConfig } from "./_config.ts";

const JWT_ISSUER = "https://issuer.example";
const JWT_SECRET = "test-jwt-secret-with-at-least-32-bytes";
const WRONG_JWT_SECRET = "wrong-jwt-secret-with-at-least-32-bytes";
const JWT_SECRET_BYTES = new TextEncoder().encode(JWT_SECRET);

Deno.test("none authentication middleware delegates without credentials", async () => {
	const middleware = createAuthenticationMiddleware(parseHostedRuntimeConfig({ authMode: AuthMode.None }));
	const handler = middleware((_request) => Promise.resolve(new Response("accepted", { status: 202 })));

	const response = await handler(
		new Request("https://mcp.example/mcp", {
			headers: { authorization: "not-a-bearer-token" },
		}),
	);

	assertEquals(response.status, 202);
	assertEquals(await response.text(), "accepted");
});

Deno.test("JWT authentication middleware delegates for a valid token without sub", async () => {
	const token = await createJwt({ issuer: JWT_ISSUER, expiresAt: futureExpiration() });
	const handler = createJwtHandler();

	const response = await handler(createRequest(token));

	assertEquals(response.status, 204);
});

Deno.test("JWT authentication middleware ignores a valid sub claim", async () => {
	const token = await createJwt({
		issuer: JWT_ISSUER,
		expiresAt: futureExpiration(),
		subject: "client-a",
	});
	const handler = createJwtHandler();

	assertEquals((await handler(createRequest(token))).status, 204);
});

Deno.test("JWT authentication middleware rejects missing and malformed bearer credentials", async () => {
	const handler = createJwtHandler();

	await assertAuthenticationRejected(() => handler(new Request("https://mcp.example/mcp")));
	await assertAuthenticationRejected(() => handler(createRequest("not-a-jwt")));
});

Deno.test("JWT authentication middleware rejects non-HS256 algorithms", async () => {
	const token = await createJwt({
		algorithm: JwtAlgorithm.Hs384,
		issuer: JWT_ISSUER,
		expiresAt: futureExpiration(),
	});

	await assertAuthenticationRejected(() => createJwtHandler()(createRequest(token)));
});

Deno.test("JWT authentication middleware rejects signatures from another secret", async () => {
	const token = await createJwt({
		issuer: JWT_ISSUER,
		expiresAt: futureExpiration(),
		secret: WRONG_JWT_SECRET,
	});

	await assertAuthenticationRejected(() => createJwtHandler()(createRequest(token)));
});

Deno.test("JWT authentication middleware rejects a different issuer", async () => {
	const token = await createJwt({
		issuer: "https://other-issuer.example",
		expiresAt: futureExpiration(),
	});

	await assertAuthenticationRejected(() => createJwtHandler()(createRequest(token)));
});

Deno.test("JWT authentication middleware requires a future expiration", async () => {
	const missingExpiration = await createJwt({ issuer: JWT_ISSUER });
	const expired = await createJwt({ issuer: JWT_ISSUER, expiresAt: Math.floor(Date.now() / 1_000) - 1 });

	await assertAuthenticationRejected(() => createJwtHandler()(createRequest(missingExpiration)));
	await assertAuthenticationRejected(() => createJwtHandler()(createRequest(expired)));
});

function createJwtHandler(): (request: Request) => Promise<Response> {
	const config = parseHostedRuntimeConfig({
		authMode: AuthMode.Jwt,
		jwtIssuer: JWT_ISSUER,
		jwtSecret: JWT_SECRET,
	});
	const middleware = createAuthenticationMiddleware(config);
	return middleware((_request) => Promise.resolve(new Response(null, { status: 204 })));
}

function createRequest(token: string): Request {
	return new Request("https://mcp.example/mcp", {
		headers: { authorization: `Bearer ${token}` },
	});
}

type JwtFixtureOptions = {
	algorithm?: JwtAlgorithm;
	issuer: string;
	expiresAt?: number;
	secret?: string;
	subject?: string;
};

async function createJwt(options: JwtFixtureOptions): Promise<string> {
	let token = new SignJWT({}).setProtectedHeader({ alg: options.algorithm ?? JwtAlgorithm.Hs256 })
		.setIssuer(options.issuer);
	if (options.expiresAt !== undefined) {
		token = token.setExpirationTime(options.expiresAt);
	}
	if (options.subject !== undefined) {
		token = token.setSubject(options.subject);
	}
	return await token.sign(
		options.secret === undefined ? JWT_SECRET_BYTES : new TextEncoder().encode(options.secret),
	);
}

function futureExpiration(): number {
	return Math.floor(Date.now() / 1_000) + 60;
}

async function assertAuthenticationRejected(operation: () => Promise<Response>): Promise<void> {
	await assertRejects(operation, AuthenticationRequiredError, "Authentication required.");
}
