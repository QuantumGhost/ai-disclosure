import { createConfiguredHostedRequestHandler, type HostedRequestHandler } from "./_handler.ts";
import { readDenoHostedRuntimeConfig } from "./_runtime_config.ts";
import { createJsonTelemetrySink, type TelemetrySink } from "./_telemetry.ts";

export type DenoEnvironmentReader = {
	get(name: string): string | undefined;
};

export function createDenoHostedRequestHandler(
	environment: DenoEnvironmentReader = Deno.env,
	telemetry: TelemetrySink = createJsonTelemetrySink(),
): HostedRequestHandler {
	return createConfiguredHostedRequestHandler({
		config: readDenoHostedRuntimeConfig(environment),
		telemetry,
	});
}
