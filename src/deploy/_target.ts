import { err, ok } from "neverthrow";

import { createErrorContext, type ErrorContext, type Result } from "../result/result.ts";

export enum DeploymentConfigFailureReason {
	MissingSetting = "missing_setting",
}

export enum DeploymentSetting {
	CloudflareWorkerName = "CLOUDFLARE_WORKER_NAME",
	DenoDeployApp = "DENO_DEPLOY_APP",
	DenoDeployOrg = "DENO_DEPLOY_ORG",
}

export type DeploymentConfigFailure = ErrorContext & {
	reason: DeploymentConfigFailureReason.MissingSetting;
	setting: DeploymentSetting;
};

export function parseDeploymentSetting(
	value: string | undefined,
	setting: DeploymentSetting,
): Result<string, DeploymentConfigFailure> {
	const normalizedValue = value?.trim();
	if (!normalizedValue) {
		return err({
			...createErrorContext(new Error("Required deployment setting is missing.")),
			reason: DeploymentConfigFailureReason.MissingSetting,
			setting,
		});
	}

	return ok(normalizedValue);
}
