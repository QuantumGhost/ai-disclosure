import { errors, jwtVerify } from "jose";
import { z } from "zod";

import { AuthMode, type HostedRuntimeConfig } from "./_config.ts";

const BEARER_PREFIX = "Bearer ";

export enum JwtAlgorithm {
	Hs256 = "HS256",
	Hs384 = "HS384",
}

const JwtAuthenticationConfigSchema = z.object({
	authMode: z.literal(AuthMode.Jwt),
	jwtIssuer: z.string(),
	jwtSecret: z.string(),
});

type JwtAuthenticationConfig = z.infer<typeof JwtAuthenticationConfigSchema>;

const VerifiedJwtClaimsSchema = z.object({
	iss: z.string(),
	exp: z.number().finite(),
});

type HostedPostHandler<TResult> = (request: Request) => Promise<TResult>;

export interface AuthenticationMiddleware {
	<TResult>(next: HostedPostHandler<TResult>): HostedPostHandler<TResult>;
}

type AuthenticationMiddlewareFactory = (config: HostedRuntimeConfig) => AuthenticationMiddleware;

const AUTHENTICATION_MIDDLEWARE_FACTORIES = {
	[AuthMode.None]: (_config) => createNoneAuthenticationMiddleware(),
	[AuthMode.Jwt]: (config) => createJwtAuthenticationMiddleware(JwtAuthenticationConfigSchema.parse(config)),
} satisfies Record<AuthMode, AuthenticationMiddlewareFactory>;

export class AuthenticationRequiredError extends Error {
	constructor() {
		super("Authentication required.");
		this.name = "AuthenticationRequiredError";
	}
}

export function createAuthenticationMiddleware(config: HostedRuntimeConfig): AuthenticationMiddleware {
	return AUTHENTICATION_MIDDLEWARE_FACTORIES[config.authMode](config);
}

function createNoneAuthenticationMiddleware(): AuthenticationMiddleware {
	return function wrap<TResult>(next: HostedPostHandler<TResult>): HostedPostHandler<TResult> {
		return next;
	};
}

function createJwtAuthenticationMiddleware(config: JwtAuthenticationConfig): AuthenticationMiddleware {
	const secret = new TextEncoder().encode(config.jwtSecret);

	return function wrap<TResult>(next: HostedPostHandler<TResult>): HostedPostHandler<TResult> {
		return async (request: Request): Promise<TResult> => {
			const token = readBearerToken(request.headers.get("authorization"));
			try {
				const verifiedJwt = await jwtVerify(token, secret, {
					algorithms: [JwtAlgorithm.Hs256],
					issuer: config.jwtIssuer,
					requiredClaims: ["iss", "exp"],
				});
				VerifiedJwtClaimsSchema.parse(verifiedJwt.payload);
			} catch (error) {
				if (error instanceof errors.JOSEError || error instanceof z.ZodError) {
					throw new AuthenticationRequiredError();
				}
				throw error;
			}
			return await next(request);
		};
	};
}

function readBearerToken(authorizationHeader: string | null): string {
	if (authorizationHeader === null || !authorizationHeader.startsWith(BEARER_PREFIX)) {
		throw new AuthenticationRequiredError();
	}

	const token = authorizationHeader.slice(BEARER_PREFIX.length);
	if (token.length === 0) {
		throw new AuthenticationRequiredError();
	}
	return token;
}
