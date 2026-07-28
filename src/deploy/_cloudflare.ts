type CloudflareDeployEnvironment = {
	CLOUDFLARE_WORKER_NAME?: string;
};

type CloudflareDeployTarget = {
	workerName: string;
};

export function parseCloudflareDeployTarget(
	environment: CloudflareDeployEnvironment,
): Result<CloudflareDeployTarget, DeploymentConfigFailure> {
	return parseDeploymentSetting(
		environment.CLOUDFLARE_WORKER_NAME,
		DeploymentSetting.CloudflareWorkerName,
	).map((workerName) => ({ workerName }));
}

export function buildCloudflareDeployArguments(target: CloudflareDeployTarget): string[] {
	return [
		"run",
		"--node-modules-dir=auto",
		"-A",
		"npm:wrangler@^4.33.2",
		"deploy",
		"--name",
		target.workerName,
		"--config",
		"wrangler.jsonc",
	];
}
import { type Result } from "../result/result.ts";

import { type DeploymentConfigFailure, DeploymentSetting, parseDeploymentSetting } from "./_target.ts";
