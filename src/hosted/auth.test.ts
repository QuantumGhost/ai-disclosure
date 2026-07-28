import { assert, assertEquals, assertInstanceOf, assertRejects } from "@std/assert";
import { SignJWT } from "jose";
import { ok } from "neverthrow";

import type { ResultAsync } from "../result/result.ts";
import {
	type AuthenticationFailure,
	AuthenticationRejection,
	createAuthenticationMiddleware,
	JwtAlgorithm,
} from "./_auth.ts";
import {
	AuthMode,
	type HostedRuntimeConfig,
	type HostedRuntimeConfigInput,
	parseHostedRuntimeConfig,
} from "./_config.ts";

const JWT_ISSUER = "https://issuer.example";
const JWT_SECRET = "test-jwt-secret-with-at-least-32-bytes";
const WRONG_JWT_SECRET = "wrong-jwt-secret-with-at-least-32-bytes";
const JWT_SECRET_BYTES = new TextEncoder().encode(JWT_SECRET);

Deno.test("none authentication middleware delegates without credentials", async () => {
	const middleware = createAuthenticationMiddleware(parseTestHostedRuntimeConfig({ authMode: AuthMode.None }));
	const handler = middleware((_request) => Promise.resolve("accepted"));

	const result = await handler(
		new Request("https://mcp.example/mcp", {
			headers: { authorization: "not-a-bearer-token" },
		}),
	);

	assertEquals(result, ok("accepted"));
});

Deno.test("JWT authentication middleware delegates for a valid token without sub", async () => {
	const token = await createJwt({ issuer: JWT_ISSUER, expiresAt: futureExpiration() });
	const handler = createJwtHandler();

	assertEquals(await handler(createRequest(token)), ok("accepted"));
});

Deno.test("JWT authentication middleware ignores a valid sub claim", async () => {
	const token = await createJwt({
		issuer: JWT_ISSUER,
		expiresAt: futureExpiration(),
		subject: "client-a",
	});
	const handler = createJwtHandler();

	assertEquals(await handler(createRequest(token)), ok("accepted"));
});

Deno.test("JWT authentication middleware rejects missing and malformed bearer credentials", async () => {
	const handler = createJwtHandler();

	await assertAuthenticationRejected(() => handler(new Request("https://mcp.example/mcp")));
	await assertAuthenticationRejected(() =>
		handler(new Request("https://mcp.example/mcp", { headers: { authorization: "Basic token" } }))
	);
	await assertAuthenticationRejected(() => handler(createRequest("")));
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

Deno.test("JWT authentication middleware rejects invalid claim types", async () => {
	const invalidExpiration = await createJwt({
		issuer: JWT_ISSUER,
		invalidExpiration: true,
	});

	await assertAuthenticationRejected(() => createJwtHandler()(createRequest(invalidExpiration)));
});

Deno.test("JWT authentication middleware preserves unknown verifier failures", async () => {
	const middleware = createAuthenticationMiddleware(
		parseTestHostedRuntimeConfig({
			authMode: AuthMode.Jwt,
			jwtIssuer: JWT_ISSUER,
			jwtSecret: JWT_SECRET,
		}),
		() => Promise.reject(new Error("sensitive verifier failure")),
	);
	const handler = middleware((_request) => Promise.resolve("accepted"));

	await assertRejects(
		async () => {
			await handler(createRequest("syntactically-valid-token"));
		},
		Error,
		"sensitive verifier failure",
	);
});

function createJwtHandler() {
	const config = parseTestHostedRuntimeConfig({
		authMode: AuthMode.Jwt,
		jwtIssuer: JWT_ISSUER,
		jwtSecret: JWT_SECRET,
	});
	const middleware = createAuthenticationMiddleware(config);
	return middleware((_request) => Promise.resolve("accepted"));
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
	invalidExpiration?: boolean;
	secret?: string;
	subject?: string;
};

async function createJwt(options: JwtFixtureOptions): Promise<string> {
	let token = new SignJWT(options.invalidExpiration === true ? { exp: Number.NaN } : {})
		.setProtectedHeader({ alg: options.algorithm ?? JwtAlgorithm.Hs256 })
		.setIssuer(options.issuer);
	if (options.expiresAt !== undefined && options.invalidExpiration !== true) {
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

async function assertAuthenticationRejected(
	operation: () => ResultAsync<string, AuthenticationFailure>,
): Promise<void> {
	const authenticationResult = await operation();
	assert(authenticationResult.isErr());
	assertEquals(authenticationResult.error.rejection, AuthenticationRejection.Required);
	assertInstanceOf(authenticationResult.error.trace, Error);
	assert(typeof authenticationResult.error.trace.stack === "string");
	assertEquals(authenticationResult.error.context, []);
}

function parseTestHostedRuntimeConfig(input: HostedRuntimeConfigInput): HostedRuntimeConfig {
	const configResult = parseHostedRuntimeConfig(input);
	if (configResult.isErr()) {
		throw new Error("Expected valid hosted test configuration.");
	}
	return configResult.value;
}
