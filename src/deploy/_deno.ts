import type { Result } from "../result/result.ts";
import { type DeploymentConfigFailure, DeploymentSetting, parseDeploymentSetting } from "./_target.ts";

type DenoDeployEnvironment = {
	DENO_DEPLOY_ORG?: string;
	DENO_DEPLOY_APP?: string;
};

type DenoDeployTarget = {
	org: string;
	app: string;
};

export function parseDenoDeployTarget(
	environment: DenoDeployEnvironment,
): Result<DenoDeployTarget, DeploymentConfigFailure> {
	return parseDeploymentSetting(environment.DENO_DEPLOY_ORG, DeploymentSetting.DenoDeployOrg).andThen((org) =>
		parseDeploymentSetting(environment.DENO_DEPLOY_APP, DeploymentSetting.DenoDeployApp).map((app) => ({
			org,
			app,
		}))
	);
}

export function buildDenoDeployArguments(target: DenoDeployTarget): string[] {
	return [
		"deploy",
		"--json",
		"--non-interactive",
		"--org",
		target.org,
		"--app",
		target.app,
		"--prod",
		"--config",
		"deno.jsonc",
		".",
	];
}
