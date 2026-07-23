import { createJsonTelemetrySink, type TelemetrySink } from "../src/hosted/capabilities.ts";
import { type HostedRuntimeBindings, parseHostedRuntimeBindings } from "../src/hosted/bindings.ts";
import type { HostedRuntimeConfig } from "../src/hosted/config.ts";
import { createHostedRequestHandler, type HostedRequestHandler } from "../src/hosted/handler.ts";

export type CloudflareHostedEnvironment = HostedRuntimeBindings;

export type CloudflareWorkerOptions = {
	telemetry?: TelemetrySink;
};

export type CloudflareWorker = {
	fetch(request: Request, environment: CloudflareHostedEnvironment, executionContext: unknown): Promise<Response>;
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
			_executionContext: unknown,
		): Promise<Response> {
			requestHandler ??= createHostedRequestHandler({
				config: parseCloudflareHostedRuntimeConfig(environment),
				telemetry: options.telemetry ?? createJsonTelemetrySink(),
			});
			return requestHandler(request);
		},
	};
}

export default createCloudflareWorker();
