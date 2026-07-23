import { z } from "zod";

import { type HostedRuntimeConfig, type HostedRuntimeConfigInput, parseHostedRuntimeConfig } from "./_config.ts";

export const HOSTED_RUNTIME_BINDING_NAMES = [
	"AUTH_MODE",
	"JWT_ISSUER",
	"JWT_SECRET",
	"MCP_ALLOWED_ORIGINS",
	"MCP_MAX_REQUEST_BYTES",
	"MCP_REQUEST_TIMEOUT_MS",
	"MCP_TELEMETRY_ENABLED",
] as const;

export type HostedRuntimeBindings = {
	AUTH_MODE?: string;
	JWT_ISSUER?: string;
	JWT_SECRET?: string;
	MCP_ALLOWED_ORIGINS?: string;
	MCP_MAX_REQUEST_BYTES?: string;
	MCP_REQUEST_TIMEOUT_MS?: string;
	MCP_TELEMETRY_ENABLED?: string;
};

const HostedRuntimeBindingsSchema = z.object({
	AUTH_MODE: z.string().optional(),
	JWT_ISSUER: z.string().optional(),
	JWT_SECRET: z.string().optional(),
	MCP_ALLOWED_ORIGINS: z.string().optional(),
	MCP_MAX_REQUEST_BYTES: z.string().optional(),
	MCP_REQUEST_TIMEOUT_MS: z.string().optional(),
	MCP_TELEMETRY_ENABLED: z.string().optional(),
}).passthrough().transform((bindings) => ({
	AUTH_MODE: bindings.AUTH_MODE,
	JWT_ISSUER: bindings.JWT_ISSUER,
	JWT_SECRET: bindings.JWT_SECRET,
	MCP_ALLOWED_ORIGINS: bindings.MCP_ALLOWED_ORIGINS,
	MCP_MAX_REQUEST_BYTES: bindings.MCP_MAX_REQUEST_BYTES,
	MCP_REQUEST_TIMEOUT_MS: bindings.MCP_REQUEST_TIMEOUT_MS,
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
		authMode: parsedBindings.data.AUTH_MODE,
		jwtIssuer: parsedBindings.data.JWT_ISSUER,
		jwtSecret: parsedBindings.data.JWT_SECRET,
		allowedOrigins: parsedBindings.data.MCP_ALLOWED_ORIGINS,
		maxRequestBytes: parsedBindings.data.MCP_MAX_REQUEST_BYTES,
		requestTimeoutMs: parsedBindings.data.MCP_REQUEST_TIMEOUT_MS,
		telemetryEnabled: parsedBindings.data.MCP_TELEMETRY_ENABLED,
	};
	return parseHostedRuntimeConfig(input);
}

function isHostedRuntimeBindingName(name: string): name is typeof HOSTED_RUNTIME_BINDING_NAMES[number] {
	return HOSTED_RUNTIME_BINDING_NAMES.some((bindingName) => bindingName === name);
}
