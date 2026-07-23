import { z } from "zod";

export const DEFAULT_MAX_REQUEST_BYTES = 64 * 1024;
export const DEFAULT_REQUEST_TIMEOUT_MS = 5_000;
export const DEFAULT_RATE_LIMIT_REQUESTS = 60;
export const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;

export type HostedRuntimeConfigInput = {
	authToken?: string;
	allowedOrigins?: string;
	maxRequestBytes?: string;
	requestTimeoutMs?: string;
	rateLimitRequests?: string;
	rateLimitWindowMs?: string;
	telemetryEnabled?: string;
};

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

const HostedRuntimeConfigSchema = z.object({
	authToken: z.string().min(32).refine(
		(token) => token.trim() === token,
		"Token must not contain surrounding whitespace.",
	),
	allowedOrigins: AllowedOriginsSchema,
	maxRequestBytes: z.coerce.number().int().min(1_024).max(1024 * 1024).default(DEFAULT_MAX_REQUEST_BYTES),
	requestTimeoutMs: z.coerce.number().int().min(100).max(30_000).default(DEFAULT_REQUEST_TIMEOUT_MS),
	rateLimitRequests: z.coerce.number().int().min(1).max(10_000).default(DEFAULT_RATE_LIMIT_REQUESTS),
	rateLimitWindowMs: z.coerce.number().int().min(1_000).max(3_600_000).default(DEFAULT_RATE_LIMIT_WINDOW_MS),
	telemetryEnabled: z.enum(["true", "false"]).default("true").transform((enabled) => enabled === "true"),
});

export type HostedRuntimeConfig = z.infer<typeof HostedRuntimeConfigSchema>;

export function parseHostedRuntimeConfig(input: HostedRuntimeConfigInput): HostedRuntimeConfig {
	return HostedRuntimeConfigSchema.parse(input);
}
