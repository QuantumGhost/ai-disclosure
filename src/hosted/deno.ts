import type { Result } from "neverthrow";

import { type HostedConfigFailure, HostedConfigFailureKind } from "./config.ts";
import { createConfiguredHostedRequestHandler, type HostedRequestHandler } from "./_handler.ts";
import { readDenoHostedRuntimeConfig } from "./_runtime_config.ts";
import { createJsonTelemetrySink, type TelemetrySink } from "./_telemetry.ts";

export { type HostedConfigFailure, HostedConfigFailureKind, HostedConfigSetting } from "./config.ts";

export type DenoEnvironmentReader = {
	get(name: string): string | undefined;
};

export function createDenoHostedRequestHandler(
	environment: DenoEnvironmentReader = Deno.env,
	telemetry: TelemetrySink = createJsonTelemetrySink(),
): Result<HostedRequestHandler, HostedConfigFailure> {
	return readDenoHostedRuntimeConfig(environment).map((config) =>
		createConfiguredHostedRequestHandler({
			config,
			telemetry,
		})
	);
}

export function formatDenoHostedConfigFailure(failure: HostedConfigFailure): string {
	switch (failure.kind) {
		case HostedConfigFailureKind.InvalidBinding:
			return `${failure.binding} must be a string.`;
		case HostedConfigFailureKind.InvalidBindings:
			return "Hosted runtime bindings must be an object with supported string values.";
		case HostedConfigFailureKind.InvalidSetting:
			return `Hosted configuration setting ${failure.setting} is invalid.`;
	}
}
