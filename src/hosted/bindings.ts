import { type HostedRuntimeConfig, type HostedRuntimeConfigInput, parseHostedRuntimeConfig } from "./config.ts";

export const HOSTED_RUNTIME_BINDING_NAMES = [
	"MCP_AUTH_TOKEN",
	"MCP_ALLOWED_ORIGINS",
	"MCP_MAX_REQUEST_BYTES",
	"MCP_REQUEST_TIMEOUT_MS",
	"MCP_RATE_LIMIT_REQUESTS",
	"MCP_RATE_LIMIT_WINDOW_MS",
	"MCP_TELEMETRY_ENABLED",
] as const;

export type HostedRuntimeBindings = Record<string, unknown>;

export function parseHostedRuntimeBindings(bindings: HostedRuntimeBindings): HostedRuntimeConfig {
	const input: HostedRuntimeConfigInput = {
		authToken: readOptionalString(bindings, "MCP_AUTH_TOKEN"),
		allowedOrigins: readOptionalString(bindings, "MCP_ALLOWED_ORIGINS"),
		maxRequestBytes: readOptionalString(bindings, "MCP_MAX_REQUEST_BYTES"),
		requestTimeoutMs: readOptionalString(bindings, "MCP_REQUEST_TIMEOUT_MS"),
		rateLimitRequests: readOptionalString(bindings, "MCP_RATE_LIMIT_REQUESTS"),
		rateLimitWindowMs: readOptionalString(bindings, "MCP_RATE_LIMIT_WINDOW_MS"),
		telemetryEnabled: readOptionalString(bindings, "MCP_TELEMETRY_ENABLED"),
	};
	return parseHostedRuntimeConfig(input);
}

function readOptionalString(bindings: HostedRuntimeBindings, name: string): string | undefined {
	const binding = bindings[name];
	if (binding === undefined) {
		return undefined;
	}
	if (typeof binding !== "string") {
		throw new TypeError(`${name} must be a string.`);
	}
	return binding;
}
