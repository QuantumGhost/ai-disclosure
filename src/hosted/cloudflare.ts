import type { HostedRuntimeBindings } from "./_bindings.ts";
import {
	createConfiguredHostedRequestHandler,
	createHostedInternalErrorResponse,
	type HostedRequestHandler,
} from "./_handler.ts";
import { parseCloudflareHostedRuntimeConfig } from "./_runtime_config.ts";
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

export function createCloudflareWorker(options: CloudflareWorkerOptions = {}): CloudflareWorker {
	let requestHandler: HostedRequestHandler | undefined;

	return {
		fetch(
			request: Request,
			environment: CloudflareHostedEnvironment,
			_executionContext: CloudflareExecutionContext,
		): Promise<Response> {
			if (requestHandler === undefined) {
				const configResult = parseCloudflareHostedRuntimeConfig(environment);
				if (configResult.isErr()) {
					return Promise.resolve(createHostedInternalErrorResponse());
				}
				requestHandler = createConfiguredHostedRequestHandler({
					config: configResult.value,
					telemetry: options.telemetry ?? createJsonTelemetrySink(),
				});
			}
			return requestHandler(request);
		},
	};
}
