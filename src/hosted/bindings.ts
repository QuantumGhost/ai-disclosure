import { z } from "zod";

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

export type HostedRuntimeBindings = {
	MCP_AUTH_TOKEN?: string;
	MCP_ALLOWED_ORIGINS?: string;
	MCP_MAX_REQUEST_BYTES?: string;
	MCP_REQUEST_TIMEOUT_MS?: string;
	MCP_RATE_LIMIT_REQUESTS?: string;
	MCP_RATE_LIMIT_WINDOW_MS?: string;
	MCP_TELEMETRY_ENABLED?: string;
};

const HostedRuntimeBindingsSchema = z.object({
	MCP_AUTH_TOKEN: z.string().optional(),
	MCP_ALLOWED_ORIGINS: z.string().optional(),
	MCP_MAX_REQUEST_BYTES: z.string().optional(),
	MCP_REQUEST_TIMEOUT_MS: z.string().optional(),
	MCP_RATE_LIMIT_REQUESTS: z.string().optional(),
	MCP_RATE_LIMIT_WINDOW_MS: z.string().optional(),
	MCP_TELEMETRY_ENABLED: z.string().optional(),
}).passthrough().transform((bindings) => ({
	MCP_AUTH_TOKEN: bindings.MCP_AUTH_TOKEN,
	MCP_ALLOWED_ORIGINS: bindings.MCP_ALLOWED_ORIGINS,
	MCP_MAX_REQUEST_BYTES: bindings.MCP_MAX_REQUEST_BYTES,
	MCP_REQUEST_TIMEOUT_MS: bindings.MCP_REQUEST_TIMEOUT_MS,
	MCP_RATE_LIMIT_REQUESTS: bindings.MCP_RATE_LIMIT_REQUESTS,
	MCP_RATE_LIMIT_WINDOW_MS: bindings.MCP_RATE_LIMIT_WINDOW_MS,
	MCP_TELEMETRY_ENABLED: bindings.MCP_TELEMETRY_ENABLED,
}));

export function parseHostedRuntimeBindings(bindings: unknown): HostedRuntimeConfig {
	const parsedBindings = HostedRuntimeBindingsSchema.safeParse(bindings);
	if (!parsedBindings.success) {
		const bindingName = parsedBindings.error.issues[0]?.path[0];
		if (typeof bindingName === "string" && isHostedRuntimeBindingName(bindingName)) {
			throw new TypeError(`${bindingName} must be a string.`);
		}
		throw new TypeError("Hosted runtime bindings must be an object with supported string values.");
	}

	const input: HostedRuntimeConfigInput = {
		authToken: parsedBindings.data.MCP_AUTH_TOKEN,
		allowedOrigins: parsedBindings.data.MCP_ALLOWED_ORIGINS,
		maxRequestBytes: parsedBindings.data.MCP_MAX_REQUEST_BYTES,
		requestTimeoutMs: parsedBindings.data.MCP_REQUEST_TIMEOUT_MS,
		rateLimitRequests: parsedBindings.data.MCP_RATE_LIMIT_REQUESTS,
		rateLimitWindowMs: parsedBindings.data.MCP_RATE_LIMIT_WINDOW_MS,
		telemetryEnabled: parsedBindings.data.MCP_TELEMETRY_ENABLED,
	};
	return parseHostedRuntimeConfig(input);
}

function isHostedRuntimeBindingName(name: string): name is typeof HOSTED_RUNTIME_BINDING_NAMES[number] {
	return HOSTED_RUNTIME_BINDING_NAMES.some((bindingName) => bindingName === name);
}
