import { createJsonTelemetrySink, type TelemetrySink } from "./capabilities.ts";
import { type HostedRuntimeBindings, parseHostedRuntimeBindings } from "./bindings.ts";
import type { HostedRuntimeConfig } from "./config.ts";
import { createConfiguredHostedRequestHandler, type HostedRequestHandler } from "./handler.ts";

export type CloudflareHostedEnvironment = HostedRuntimeBindings;

export type CloudflareWorkerOptions = {
	telemetry?: TelemetrySink;
};

export type CloudflareExecutionContext = {
	waitUntil(promise: Promise<void>): void;
	passThroughOnException(): void;
};

export type CloudflareWorker = {
	fetch(
		request: Request,
		environment: CloudflareHostedEnvironment,
		executionContext: CloudflareExecutionContext,
	): Promise<Response>;
};

export function parseCloudflareHostedRuntimeConfig(
	environment: CloudflareHostedEnvironment,
): HostedRuntimeConfig {
	return parseHostedRuntimeBindings(environment);
}

export function createCloudflareWorker(options: CloudflareWorkerOptions = {}): CloudflareWorker {
	let requestHandler: HostedRequestHandler | undefined;

	return {
		fetch(
			request: Request,
			environment: CloudflareHostedEnvironment,
			_executionContext: CloudflareExecutionContext,
		): Promise<Response> {
			requestHandler ??= createConfiguredHostedRequestHandler({
				config: parseCloudflareHostedRuntimeConfig(environment),
				telemetry: options.telemetry ?? createJsonTelemetrySink(),
			});
			return requestHandler(request);
		},
	};
}
