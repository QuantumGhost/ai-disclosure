import { assert, assertEquals, assertInstanceOf } from "@std/assert";
import { ok } from "neverthrow";

import type { ErrorContext } from "../result/result.ts";

import {
	AuthMode,
	BooleanEnvironmentValue,
	DEFAULT_MAX_REQUEST_BYTES,
	DEFAULT_REQUEST_TIMEOUT_MS,
	type HostedConfigFailure,
	HostedConfigIssue,
	HostedConfigSetting,
	parseHostedRuntimeConfig,
} from "./_config.ts";

const JWT_ISSUER = "https://issuer.example";
const JWT_SECRET = "test-jwt-secret-with-at-least-32-bytes";

Deno.test("parseHostedRuntimeConfig defaults to JWT authentication", () => {
	const input = {
		allowedOrigins: "",
		jwtIssuer: JWT_ISSUER,
		jwtSecret: JWT_SECRET,
	};

	assertEquals(
		parseHostedRuntimeConfig(input),
		ok({
			authMode: AuthMode.Jwt,
			jwtIssuer: JWT_ISSUER,
			jwtSecret: JWT_SECRET,
			allowedOrigins: [],
			maxRequestBytes: DEFAULT_MAX_REQUEST_BYTES,
			requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
			telemetryEnabled: true,
		}),
	);
});

Deno.test("parseHostedRuntimeConfig normalizes explicit JWT configuration", () => {
	const input = {
		authMode: AuthMode.Jwt,
		jwtIssuer: JWT_ISSUER,
		jwtSecret: JWT_SECRET,
		allowedOrigins: "https://example.com, https://admin.example.com:8443/path",
		maxRequestBytes: "32768",
		requestTimeoutMs: "2500",
		telemetryEnabled: BooleanEnvironmentValue.False,
	};

	assertEquals(
		parseHostedRuntimeConfig(input),
		ok({
			authMode: AuthMode.Jwt,
			jwtIssuer: JWT_ISSUER,
			jwtSecret: JWT_SECRET,
			allowedOrigins: ["https://example.com", "https://admin.example.com:8443"],
			maxRequestBytes: 32768,
			requestTimeoutMs: 2500,
			telemetryEnabled: false,
		}),
	);
});

Deno.test("parseHostedRuntimeConfig accepts none mode without JWT configuration", () => {
	const input = {
		authMode: AuthMode.None,
		allowedOrigins: "",
	};

	assertEquals(
		parseHostedRuntimeConfig(input),
		ok({
			authMode: AuthMode.None,
			allowedOrigins: [],
			maxRequestBytes: DEFAULT_MAX_REQUEST_BYTES,
			requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
			telemetryEnabled: true,
		}),
	);
});

Deno.test("parseHostedRuntimeConfig omits stale JWT strings in none mode", () => {
	const input = {
		authMode: AuthMode.None,
		jwtIssuer: " ",
		jwtSecret: "too-short",
		allowedOrigins: "",
	};

	assertEquals(
		parseHostedRuntimeConfig(input),
		ok({
			authMode: AuthMode.None,
			allowedOrigins: [],
			maxRequestBytes: DEFAULT_MAX_REQUEST_BYTES,
			requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
			telemetryEnabled: true,
		}),
	);
});

Deno.test("parseHostedRuntimeConfig rejects missing or invalid JWT configuration", () => {
	assertHostedConfigFailure(
		parseHostedRuntimeConfig({}),
		{ issue: HostedConfigIssue.InvalidSetting, setting: HostedConfigSetting.JwtIssuer },
	);
	assertHostedConfigFailure(
		parseHostedRuntimeConfig({ allowedOrigins: "", jwtIssuer: JWT_ISSUER }),
		{ issue: HostedConfigIssue.InvalidSetting, setting: HostedConfigSetting.JwtSecret },
	);
	assertHostedConfigFailure(
		parseHostedRuntimeConfig({
			allowedOrigins: "",
			jwtIssuer: ` ${JWT_ISSUER}`,
			jwtSecret: JWT_SECRET,
		}),
		{ issue: HostedConfigIssue.InvalidSetting, setting: HostedConfigSetting.JwtIssuer },
	);
	assertHostedConfigFailure(
		parseHostedRuntimeConfig({
			allowedOrigins: "",
			jwtIssuer: JWT_ISSUER,
			jwtSecret: "too-short",
		}),
		{ issue: HostedConfigIssue.InvalidSetting, setting: HostedConfigSetting.JwtSecret },
	);
});

Deno.test("parseHostedRuntimeConfig rejects unsupported authentication modes", () => {
	const input = {
		authMode: "oauth",
		allowedOrigins: "",
	};

	assertHostedConfigFailure(
		parseHostedRuntimeConfig(input),
		{ issue: HostedConfigIssue.InvalidSetting, setting: HostedConfigSetting.AuthMode },
	);
});

Deno.test("parseHostedRuntimeConfig rejects invalid origins and request bounds", () => {
	const jwtInput = {
		allowedOrigins: "",
		jwtIssuer: JWT_ISSUER,
		jwtSecret: JWT_SECRET,
	};

	assertHostedConfigFailure(
		parseHostedRuntimeConfig({ ...jwtInput, allowedOrigins: "file:///tmp/test" }),
		{ issue: HostedConfigIssue.InvalidSetting, setting: HostedConfigSetting.AllowedOrigins },
	);
	assertHostedConfigFailure(
		parseHostedRuntimeConfig({ ...jwtInput, maxRequestBytes: "0" }),
		{ issue: HostedConfigIssue.InvalidSetting, setting: HostedConfigSetting.MaxRequestBytes },
	);
	assertHostedConfigFailure(
		parseHostedRuntimeConfig({ ...jwtInput, requestTimeoutMs: "not-a-number" }),
		{ issue: HostedConfigIssue.InvalidSetting, setting: HostedConfigSetting.RequestTimeoutMs },
	);
	assertHostedConfigFailure(
		parseHostedRuntimeConfig({ ...jwtInput, telemetryEnabled: "invalid" }),
		{ issue: HostedConfigIssue.InvalidSetting, setting: HostedConfigSetting.TelemetryEnabled },
	);
});

type FailureRecovery<T extends ErrorContext> = T extends ErrorContext ? Omit<T, keyof ErrorContext> : never;

function assertHostedConfigFailure(
	configResult: ReturnType<typeof parseHostedRuntimeConfig>,
	expected: FailureRecovery<HostedConfigFailure>,
): void {
	assert(configResult.isErr());
	const { trace, context, ...recovery } = configResult.error;
	assertEquals(recovery, expected);
	assertInstanceOf(trace, Error);
	assert(typeof trace.stack === "string");
	assertEquals(context, []);
}
