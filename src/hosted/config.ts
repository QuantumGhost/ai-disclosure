import type { ErrorContext } from "../result/result.ts";

export enum HostedConfigIssue {
	InvalidBinding = "invalid_binding",
	InvalidBindings = "invalid_bindings",
	InvalidSetting = "invalid_setting",
}

export enum HostedConfigBinding {
	AllowedOrigins = "MCP_ALLOWED_ORIGINS",
	AuthMode = "AUTH_MODE",
	JwtIssuer = "JWT_ISSUER",
	JwtSecret = "JWT_SECRET",
	MaxRequestBytes = "MCP_MAX_REQUEST_BYTES",
	RequestTimeoutMs = "MCP_REQUEST_TIMEOUT_MS",
	TelemetryEnabled = "MCP_TELEMETRY_ENABLED",
}

export enum HostedConfigSetting {
	AllowedOrigins = "allowedOrigins",
	AuthMode = "authMode",
	JwtIssuer = "jwtIssuer",
	JwtSecret = "jwtSecret",
	MaxRequestBytes = "maxRequestBytes",
	RequestTimeoutMs = "requestTimeoutMs",
	TelemetryEnabled = "telemetryEnabled",
}

export type HostedConfigFailure =
	& ErrorContext
	& (
		| {
			issue: HostedConfigIssue.InvalidBinding;
			binding: HostedConfigBinding;
		}
		| {
			issue: HostedConfigIssue.InvalidBindings;
		}
		| {
			issue: HostedConfigIssue.InvalidSetting;
			setting: HostedConfigSetting;
		}
	);
