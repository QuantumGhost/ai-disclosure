import type { Result } from "../result/result.ts";
import { type HostedConfigFailure, HostedConfigIssue } from "./config.ts";
import { createConfiguredHostedRequestHandler, type HostedRequestHandler } from "./_handler.ts";
import { readDenoHostedRuntimeConfig } from "./_runtime_config.ts";
import { createJsonTelemetrySink, type TelemetrySink } from "./_telemetry.ts";

export { type HostedConfigFailure, HostedConfigIssue, HostedConfigSetting } from "./config.ts";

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
	switch (failure.issue) {
		case HostedConfigIssue.InvalidBinding:
			return `${failure.binding} must be a string.`;
		case HostedConfigIssue.InvalidBindings:
			return "Hosted runtime bindings must be an object with supported string values.";
		case HostedConfigIssue.InvalidSetting:
			return `Hosted configuration setting ${failure.setting} is invalid.`;
	}
}
