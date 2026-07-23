import { HOSTED_RUNTIME_BINDING_NAMES, parseHostedRuntimeBindings } from "./_bindings.ts";
import type { HostedRuntimeConfig } from "./_config.ts";
import { createConfiguredHostedRequestHandler, type HostedRequestHandler } from "./_handler.ts";
import { createJsonTelemetrySink, type TelemetrySink } from "./_telemetry.ts";

export type DenoEnvironmentReader = {
	get(name: string): string | undefined;
};

export function readDenoHostedRuntimeConfig(
	environment: DenoEnvironmentReader = Deno.env,
): HostedRuntimeConfig {
	const bindings: Record<string, string | undefined> = {};
	for (const bindingName of HOSTED_RUNTIME_BINDING_NAMES) {
		bindings[bindingName] = environment.get(bindingName);
	}
	return parseHostedRuntimeBindings(bindings);
}

export function createDenoHostedRequestHandler(
	environment: DenoEnvironmentReader = Deno.env,
	telemetry: TelemetrySink = createJsonTelemetrySink(),
): HostedRequestHandler {
	return createConfiguredHostedRequestHandler({
		config: readDenoHostedRuntimeConfig(environment),
		telemetry,
	});
}
