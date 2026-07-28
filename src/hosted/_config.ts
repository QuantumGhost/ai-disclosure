import { err, ok } from "neverthrow";
import { z } from "zod";

import { createErrorContext, type Result } from "../result/result.ts";
import { type HostedConfigFailure, HostedConfigIssue, HostedConfigSetting } from "./config.ts";

export {
	HostedConfigBinding,
	type HostedConfigFailure,
	HostedConfigIssue,
	HostedConfigSetting,
} from "./config.ts";

export const DEFAULT_MAX_REQUEST_BYTES = 64 * 1024;
export const DEFAULT_REQUEST_TIMEOUT_MS = 5_000;

export type HostedRuntimeConfigInput = {
	authMode?: string;
	jwtIssuer?: string;
	jwtSecret?: string;
	allowedOrigins?: string;
	maxRequestBytes?: string;
	requestTimeoutMs?: string;
	telemetryEnabled?: string;
};

export enum AuthMode {
	None = "none",
	Jwt = "jwt",
}

const AuthModeSchema = z.nativeEnum(AuthMode);

export enum BooleanEnvironmentValue {
	False = "false",
	True = "true",
}

const BooleanEnvironmentValueSchema = z.nativeEnum(BooleanEnvironmentValue);

const AllowedOriginsSchema = z.string().default("")
	.transform((origins) => origins.split(",").map((origin) => origin.trim()).filter(Boolean))
	.pipe(
		z.array(z.string().url()).refine(
			(origins) =>
				origins.every((origin) => {
					const protocol = new URL(origin).protocol;
					return protocol === "https:" || protocol === "http:";
				}),
			"Origins must use http or https.",
		),
	)
	.transform((origins) => [...new Set(origins.map((origin) => new URL(origin).origin))]);

const CommonHostedRuntimeConfigSchema = z.object({
	allowedOrigins: AllowedOriginsSchema,
	maxRequestBytes: z.coerce.number().int().min(1_024).max(1024 * 1024).default(DEFAULT_MAX_REQUEST_BYTES),
	requestTimeoutMs: z.coerce.number().int().min(100).max(30_000).default(DEFAULT_REQUEST_TIMEOUT_MS),
	telemetryEnabled: BooleanEnvironmentValueSchema.default(BooleanEnvironmentValue.True).transform((enabled) =>
		enabled === BooleanEnvironmentValue.True
	),
});

const JwtIssuerSchema = z.string().min(1).refine(
	(issuer) => issuer.trim() === issuer,
	"Issuer must not contain surrounding whitespace.",
);

const JwtSecretSchema = z.string().refine(
	(secret) => secret.trim() === secret,
	"Secret must not contain surrounding whitespace.",
).refine(
	(secret) => new TextEncoder().encode(secret).byteLength >= 32,
	"Secret must encode to at least 32 bytes.",
);

const JwtHostedRuntimeConfigSchema = CommonHostedRuntimeConfigSchema.extend({
	authMode: z.literal(AuthMode.Jwt),
	jwtIssuer: JwtIssuerSchema,
	jwtSecret: JwtSecretSchema,
});

const NoneHostedRuntimeConfigSchema = CommonHostedRuntimeConfigSchema.extend({
	authMode: z.literal(AuthMode.None),
});

const HostedRuntimeConfigSchema = z.object({
	authMode: AuthModeSchema.default(AuthMode.Jwt),
}).passthrough().pipe(
	z.discriminatedUnion("authMode", [
		NoneHostedRuntimeConfigSchema,
		JwtHostedRuntimeConfigSchema,
	]),
);

export type HostedRuntimeConfig = z.infer<typeof HostedRuntimeConfigSchema>;
export function parseHostedRuntimeConfig(
	input: HostedRuntimeConfigInput,
): Result<HostedRuntimeConfig, HostedConfigFailure> {
	const parsedConfig = HostedRuntimeConfigSchema.safeParse(input);
	if (parsedConfig.success) {
		return ok(parsedConfig.data);
	}

	return err({
		...createErrorContext(new Error("Hosted configuration setting is invalid.")),
		issue: HostedConfigIssue.InvalidSetting,
		setting: parseHostedConfigSetting(parsedConfig.error.issues[0]?.path[0]),
	});
}

function parseHostedConfigSetting(issuePath: string | number | undefined): HostedConfigSetting {
	switch (issuePath) {
		case HostedConfigSetting.AllowedOrigins:
			return HostedConfigSetting.AllowedOrigins;
		case HostedConfigSetting.AuthMode:
			return HostedConfigSetting.AuthMode;
		case HostedConfigSetting.JwtIssuer:
			return HostedConfigSetting.JwtIssuer;
		case HostedConfigSetting.JwtSecret:
			return HostedConfigSetting.JwtSecret;
		case HostedConfigSetting.MaxRequestBytes:
			return HostedConfigSetting.MaxRequestBytes;
		case HostedConfigSetting.RequestTimeoutMs:
			return HostedConfigSetting.RequestTimeoutMs;
		case HostedConfigSetting.TelemetryEnabled:
			return HostedConfigSetting.TelemetryEnabled;
	}

	throw new Error("Hosted runtime schema produced an unrecognized issue path.");
}
