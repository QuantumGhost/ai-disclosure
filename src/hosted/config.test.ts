import { assertEquals } from "@std/assert";
import { err, ok } from "neverthrow";

import {
	AuthMode,
	BooleanEnvironmentValue,
	DEFAULT_MAX_REQUEST_BYTES,
	DEFAULT_REQUEST_TIMEOUT_MS,
	HostedConfigFailureKind,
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
	assertEquals(
		parseHostedRuntimeConfig({}),
		err({ kind: HostedConfigFailureKind.InvalidSetting, setting: HostedConfigSetting.JwtIssuer }),
	);
	assertEquals(
		parseHostedRuntimeConfig({ allowedOrigins: "", jwtIssuer: JWT_ISSUER }),
		err({ kind: HostedConfigFailureKind.InvalidSetting, setting: HostedConfigSetting.JwtSecret }),
	);
	assertEquals(
		parseHostedRuntimeConfig({
			allowedOrigins: "",
			jwtIssuer: ` ${JWT_ISSUER}`,
			jwtSecret: JWT_SECRET,
		}),
		err({ kind: HostedConfigFailureKind.InvalidSetting, setting: HostedConfigSetting.JwtIssuer }),
	);
	assertEquals(
		parseHostedRuntimeConfig({
			allowedOrigins: "",
			jwtIssuer: JWT_ISSUER,
			jwtSecret: "too-short",
		}),
		err({ kind: HostedConfigFailureKind.InvalidSetting, setting: HostedConfigSetting.JwtSecret }),
	);
});

Deno.test("parseHostedRuntimeConfig rejects unsupported authentication modes", () => {
	const input = {
		authMode: "oauth",
		allowedOrigins: "",
	};

	assertEquals(
		parseHostedRuntimeConfig(input),
		err({ kind: HostedConfigFailureKind.InvalidSetting, setting: HostedConfigSetting.AuthMode }),
	);
});

Deno.test("parseHostedRuntimeConfig rejects invalid origins and request bounds", () => {
	const jwtInput = {
		allowedOrigins: "",
		jwtIssuer: JWT_ISSUER,
		jwtSecret: JWT_SECRET,
	};

	assertEquals(
		parseHostedRuntimeConfig({ ...jwtInput, allowedOrigins: "file:///tmp/test" }),
		err({ kind: HostedConfigFailureKind.InvalidSetting, setting: HostedConfigSetting.AllowedOrigins }),
	);
	assertEquals(
		parseHostedRuntimeConfig({ ...jwtInput, maxRequestBytes: "0" }),
		err({ kind: HostedConfigFailureKind.InvalidSetting, setting: HostedConfigSetting.MaxRequestBytes }),
	);
	assertEquals(
		parseHostedRuntimeConfig({ ...jwtInput, requestTimeoutMs: "not-a-number" }),
		err({ kind: HostedConfigFailureKind.InvalidSetting, setting: HostedConfigSetting.RequestTimeoutMs }),
	);
	assertEquals(
		parseHostedRuntimeConfig({ ...jwtInput, telemetryEnabled: "invalid" }),
		err({ kind: HostedConfigFailureKind.InvalidSetting, setting: HostedConfigSetting.TelemetryEnabled }),
	);
});
