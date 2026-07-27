import { err, ok, type Result } from "neverthrow";

export enum DeploymentConfigFailureKind {
	MissingSetting = "missing_setting",
}

export enum DeploymentSetting {
	CloudflareWorkerName = "CLOUDFLARE_WORKER_NAME",
	DenoDeployApp = "DENO_DEPLOY_APP",
	DenoDeployOrg = "DENO_DEPLOY_ORG",
}

export type DeploymentConfigFailure = {
	kind: DeploymentConfigFailureKind.MissingSetting;
	setting: DeploymentSetting;
};

export function parseDeploymentSetting(
	value: string | undefined,
	setting: DeploymentSetting,
): Result<string, DeploymentConfigFailure> {
	const normalizedValue = value?.trim();
	if (!normalizedValue) {
		return err({ kind: DeploymentConfigFailureKind.MissingSetting, setting });
	}

	return ok(normalizedValue);
}
