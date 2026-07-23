export type DenoDeployEnvironment = {
	DENO_DEPLOY_ORG?: string;
	DENO_DEPLOY_APP?: string;
};

export type DenoDeployTarget = {
	org: string;
	app: string;
};

export function parseDenoDeployTarget(environment: DenoDeployEnvironment): DenoDeployTarget {
	return {
		org: requireNonEmptyValue(environment.DENO_DEPLOY_ORG, "DENO_DEPLOY_ORG"),
		app: requireNonEmptyValue(environment.DENO_DEPLOY_APP, "DENO_DEPLOY_APP"),
	};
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

function requireNonEmptyValue(value: string | undefined, name: keyof DenoDeployEnvironment): string {
	const normalizedValue = value?.trim();
	if (!normalizedValue) {
		throw new Error(`${name} must be set to a non-empty value.`);
	}

	return normalizedValue;
}
