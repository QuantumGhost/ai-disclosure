import { err } from "neverthrow";
import { z } from "zod";

import { createErrorContext, type Result } from "../result/result.ts";
import {
	HostedConfigBinding,
	type HostedConfigFailure,
	HostedConfigIssue,
	type HostedRuntimeConfig,
	type HostedRuntimeConfigInput,
	parseHostedRuntimeConfig,
} from "./_config.ts";

export const HOSTED_RUNTIME_BINDING_NAMES = [
	HostedConfigBinding.AuthMode,
	HostedConfigBinding.JwtIssuer,
	HostedConfigBinding.JwtSecret,
	HostedConfigBinding.AllowedOrigins,
	HostedConfigBinding.MaxRequestBytes,
	HostedConfigBinding.RequestTimeoutMs,
	HostedConfigBinding.TelemetryEnabled,
] as const;

export type HostedRuntimeBindings = {
	[HostedConfigBinding.AuthMode]?: string;
	[HostedConfigBinding.JwtIssuer]?: string;
	[HostedConfigBinding.JwtSecret]?: string;
	[HostedConfigBinding.AllowedOrigins]?: string;
	[HostedConfigBinding.MaxRequestBytes]?: string;
	[HostedConfigBinding.RequestTimeoutMs]?: string;
	[HostedConfigBinding.TelemetryEnabled]?: string;
};

const HostedRuntimeBindingsSchema = z.object({
	[HostedConfigBinding.AuthMode]: z.string().optional(),
	[HostedConfigBinding.JwtIssuer]: z.string().optional(),
	[HostedConfigBinding.JwtSecret]: z.string().optional(),
	[HostedConfigBinding.AllowedOrigins]: z.string().optional(),
	[HostedConfigBinding.MaxRequestBytes]: z.string().optional(),
	[HostedConfigBinding.RequestTimeoutMs]: z.string().optional(),
	[HostedConfigBinding.TelemetryEnabled]: z.string().optional(),
}).passthrough().transform((bindings) => ({
	[HostedConfigBinding.AuthMode]: bindings[HostedConfigBinding.AuthMode],
	[HostedConfigBinding.JwtIssuer]: bindings[HostedConfigBinding.JwtIssuer],
	[HostedConfigBinding.JwtSecret]: bindings[HostedConfigBinding.JwtSecret],
	[HostedConfigBinding.AllowedOrigins]: bindings[HostedConfigBinding.AllowedOrigins],
	[HostedConfigBinding.MaxRequestBytes]: bindings[HostedConfigBinding.MaxRequestBytes],
	[HostedConfigBinding.RequestTimeoutMs]: bindings[HostedConfigBinding.RequestTimeoutMs],
	[HostedConfigBinding.TelemetryEnabled]: bindings[HostedConfigBinding.TelemetryEnabled],
}));
const HostedConfigBindingSchema = z.nativeEnum(HostedConfigBinding);

export function parseHostedRuntimeBindings(
	bindings: unknown,
): Result<HostedRuntimeConfig, HostedConfigFailure> {
	const parsedBindings = HostedRuntimeBindingsSchema.safeParse(bindings);
	if (!parsedBindings.success) {
		const bindingName = parsedBindings.error.issues[0]?.path[0];
		const parsedBindingName = HostedConfigBindingSchema.safeParse(bindingName);
		if (parsedBindingName.success) {
			return err({
				...createErrorContext(new Error("Hosted runtime binding is invalid.")),
				issue: HostedConfigIssue.InvalidBinding,
				binding: parsedBindingName.data,
			});
		}
		return err({
			...createErrorContext(new Error("Hosted runtime bindings are invalid.")),
			issue: HostedConfigIssue.InvalidBindings,
		});
	}

	const input: HostedRuntimeConfigInput = {
		authMode: parsedBindings.data[HostedConfigBinding.AuthMode],
		jwtIssuer: parsedBindings.data[HostedConfigBinding.JwtIssuer],
		jwtSecret: parsedBindings.data[HostedConfigBinding.JwtSecret],
		allowedOrigins: parsedBindings.data[HostedConfigBinding.AllowedOrigins],
		maxRequestBytes: parsedBindings.data[HostedConfigBinding.MaxRequestBytes],
		requestTimeoutMs: parsedBindings.data[HostedConfigBinding.RequestTimeoutMs],
		telemetryEnabled: parsedBindings.data[HostedConfigBinding.TelemetryEnabled],
	};
	return parseHostedRuntimeConfig(input);
}
