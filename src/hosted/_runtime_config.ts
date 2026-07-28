import {
	HOSTED_RUNTIME_BINDING_NAMES,
	type HostedRuntimeBindings,
	parseHostedRuntimeBindings,
} from "./_bindings.ts";
import type { Result } from "../result/result.ts";
import type { HostedConfigFailure, HostedRuntimeConfig } from "./_config.ts";

type HostedEnvironmentReader = {
	get(name: string): string | undefined;
};

export function readDenoHostedRuntimeConfig(
	environment: HostedEnvironmentReader,
): Result<HostedRuntimeConfig, HostedConfigFailure> {
	const bindings: Record<string, string | undefined> = {};
	for (const bindingName of HOSTED_RUNTIME_BINDING_NAMES) {
		bindings[bindingName] = environment.get(bindingName);
	}
	return parseHostedRuntimeBindings(bindings);
}

export function parseCloudflareHostedRuntimeConfig(
	environment: HostedRuntimeBindings,
): Result<HostedRuntimeConfig, HostedConfigFailure> {
	return parseHostedRuntimeBindings(environment);
}
