import { assertEquals, assertThrows } from "@std/assert";

import {
	DEFAULT_MAX_REQUEST_BYTES,
	DEFAULT_RATE_LIMIT_REQUESTS,
	DEFAULT_RATE_LIMIT_WINDOW_MS,
	DEFAULT_REQUEST_TIMEOUT_MS,
	parseHostedRuntimeConfig,
} from "./config.ts";

const VALID_AUTH_TOKEN = "test-token-with-at-least-32-characters";

Deno.test("parseHostedRuntimeConfig applies shared secure defaults", () => {
	assertEquals(parseHostedRuntimeConfig({ authToken: VALID_AUTH_TOKEN }), {
		authToken: VALID_AUTH_TOKEN,
		allowedOrigins: [],
		maxRequestBytes: DEFAULT_MAX_REQUEST_BYTES,
		requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
		rateLimitRequests: DEFAULT_RATE_LIMIT_REQUESTS,
		rateLimitWindowMs: DEFAULT_RATE_LIMIT_WINDOW_MS,
		telemetryEnabled: true,
	});
});

Deno.test("parseHostedRuntimeConfig normalizes explicit platform-neutral values", () => {
	assertEquals(
		parseHostedRuntimeConfig({
			authToken: VALID_AUTH_TOKEN,
			allowedOrigins: "https://example.com, https://admin.example.com:8443/path",
			maxRequestBytes: "32768",
			requestTimeoutMs: "2500",
			rateLimitRequests: "12",
			rateLimitWindowMs: "30000",
			telemetryEnabled: "false",
		}),
		{
			authToken: VALID_AUTH_TOKEN,
			allowedOrigins: ["https://example.com", "https://admin.example.com:8443"],
			maxRequestBytes: 32768,
			requestTimeoutMs: 2500,
			rateLimitRequests: 12,
			rateLimitWindowMs: 30000,
			telemetryEnabled: false,
		},
	);
});

Deno.test("parseHostedRuntimeConfig rejects missing or weak authentication secrets", () => {
	assertThrows(() => parseHostedRuntimeConfig({}), Error, "authToken");
	assertThrows(() => parseHostedRuntimeConfig({ authToken: "too-short" }), Error, "authToken");
});

Deno.test("parseHostedRuntimeConfig rejects invalid origins and request bounds", () => {
	assertThrows(
		() => parseHostedRuntimeConfig({ authToken: VALID_AUTH_TOKEN, allowedOrigins: "file:///tmp/test" }),
		Error,
		"allowedOrigins",
	);
	assertThrows(
		() => parseHostedRuntimeConfig({ authToken: VALID_AUTH_TOKEN, maxRequestBytes: "0" }),
		Error,
		"maxRequestBytes",
	);
	assertThrows(
		() => parseHostedRuntimeConfig({ authToken: VALID_AUTH_TOKEN, requestTimeoutMs: "not-a-number" }),
		Error,
		"requestTimeoutMs",
	);
});
