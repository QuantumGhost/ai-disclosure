import { errors, jwtVerify, type JWTVerifyOptions, type JWTVerifyResult } from "jose";
import { err, errAsync, ok, ResultAsync as NeverthrowResultAsync } from "neverthrow";
import { z } from "zod";

import { createErrorContext, type ErrorContext, type Result, type ResultAsync } from "../result/result.ts";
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
const ExpectedJwtVerificationFailureSchema = z.union([
	z.instanceof(errors.JOSEAlgNotAllowed),
	z.instanceof(errors.JWSInvalid),
	z.instanceof(errors.JWSSignatureVerificationFailed),
	z.instanceof(errors.JWTInvalid),
	z.instanceof(errors.JWTClaimValidationFailed),
	z.instanceof(errors.JWTExpired),
]);

type HostedPostHandler<TResult> = (request: Request) => Promise<TResult>;
type AuthenticatedHostedPostHandler<TResult> = (
	request: Request,
) => ResultAsync<TResult, AuthenticationFailure>;

export interface AuthenticationMiddleware {
	<TResult>(next: HostedPostHandler<TResult>): AuthenticatedHostedPostHandler<TResult>;
}

export enum AuthenticationRejection {
	Required = "authentication_required",
}

export type AuthenticationFailure = ErrorContext & {
	rejection: AuthenticationRejection.Required;
};

export type JwtVerificationAdapter = (
	token: string,
	secret: Uint8Array,
	options: JWTVerifyOptions,
) => Promise<JWTVerifyResult>;

type AuthenticationMiddlewareFactory = (
	config: HostedRuntimeConfig,
	verifyJwt: JwtVerificationAdapter,
) => AuthenticationMiddleware;

const verifyJwt: JwtVerificationAdapter = (token, secret, options) => jwtVerify(token, secret, options);

const AUTHENTICATION_MIDDLEWARE_FACTORIES = {
	[AuthMode.None]: (_config, _verifyJwt) => createNoneAuthenticationMiddleware(),
	[AuthMode.Jwt]: (config, verificationAdapter) =>
		createJwtAuthenticationMiddleware(JwtAuthenticationConfigSchema.parse(config), verificationAdapter),
} satisfies Record<AuthMode, AuthenticationMiddlewareFactory>;

export function createAuthenticationMiddleware(
	config: HostedRuntimeConfig,
	verificationAdapter: JwtVerificationAdapter = verifyJwt,
): AuthenticationMiddleware {
	return AUTHENTICATION_MIDDLEWARE_FACTORIES[config.authMode](config, verificationAdapter);
}

function createNoneAuthenticationMiddleware(): AuthenticationMiddleware {
	return function wrap<TResult>(next: HostedPostHandler<TResult>): AuthenticatedHostedPostHandler<TResult> {
		return (request) => NeverthrowResultAsync.fromSafePromise(next(request));
	};
}

function createJwtAuthenticationMiddleware(
	config: JwtAuthenticationConfig,
	verificationAdapter: JwtVerificationAdapter,
): AuthenticationMiddleware {
	const secret = new TextEncoder().encode(config.jwtSecret);

	return function wrap<TResult>(next: HostedPostHandler<TResult>): AuthenticatedHostedPostHandler<TResult> {
		return (request) => {
			const tokenResult = readBearerToken(request.headers.get("authorization"));
			if (tokenResult.isErr()) {
				return errAsync(tokenResult.error);
			}

			return NeverthrowResultAsync.fromPromise(
				verificationAdapter(tokenResult.value, secret, {
					algorithms: [JwtAlgorithm.Hs256],
					issuer: config.jwtIssuer,
					requiredClaims: ["iss", "exp"],
				}),
				(error) => {
					const expectedFailure = ExpectedJwtVerificationFailureSchema.safeParse(error);
					if (expectedFailure.success) {
						return authenticationRequired();
					}
					throw error;
				},
			).andThen((verifiedJwt) => {
				const claimsResult = VerifiedJwtClaimsSchema.safeParse(verifiedJwt.payload);
				return claimsResult.success ? ok(undefined) : err(authenticationRequired());
			}).andThen(() => NeverthrowResultAsync.fromSafePromise(next(request)));
		};
	};
}

function readBearerToken(authorizationHeader: string | null): Result<string, AuthenticationFailure> {
	if (authorizationHeader === null || !authorizationHeader.startsWith(BEARER_PREFIX)) {
		return err(authenticationRequired());
	}

	const token = authorizationHeader.slice(BEARER_PREFIX.length);
	if (token.length === 0) {
		return err(authenticationRequired());
	}
	return ok(token);
}

function authenticationRequired(): AuthenticationFailure {
	return {
		...createErrorContext(new Error("Authentication is required.")),
		rejection: AuthenticationRejection.Required,
	};
}
