import { type HostedRuntimeBindings, parseHostedRuntimeBindings } from "./_bindings.ts";
import type { HostedRuntimeConfig } from "./_config.ts";
import { createConfiguredHostedRequestHandler, type HostedRequestHandler } from "./_handler.ts";
import { createJsonTelemetrySink, type TelemetrySink } from "./_telemetry.ts";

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
