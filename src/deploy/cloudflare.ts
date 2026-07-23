export type CloudflareDeployEnvironment = {
	CLOUDFLARE_WORKER_NAME?: string;
};

export type CloudflareDeployTarget = {
	workerName: string;
};

export function parseCloudflareDeployTarget(environment: CloudflareDeployEnvironment): CloudflareDeployTarget {
	const workerName = environment.CLOUDFLARE_WORKER_NAME?.trim();
	if (!workerName) {
		throw new Error("CLOUDFLARE_WORKER_NAME must be set to a non-empty value.");
	}

	return { workerName };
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
