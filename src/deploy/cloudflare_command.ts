import { buildCloudflareDeployArguments, parseCloudflareDeployTarget } from "./_cloudflare.ts";
import { type DeploymentConfigFailure, DeploymentConfigFailureReason } from "./_target.ts";

const targetResult = parseCloudflareDeployTarget({
	CLOUDFLARE_WORKER_NAME: Deno.env.get("CLOUDFLARE_WORKER_NAME"),
});
if (targetResult.isErr()) {
	exitForDeploymentConfigFailure(targetResult.error);
}
const command = new Deno.Command("deno", {
	args: buildCloudflareDeployArguments(targetResult.value),
	stdin: "inherit",
	stdout: "inherit",
	stderr: "inherit",
});
const status = await command.spawn().status;

if (!status.success) {
	Deno.exit(status.code);
}

function exitForDeploymentConfigFailure(failure: DeploymentConfigFailure): never {
	switch (failure.reason) {
		case DeploymentConfigFailureReason.MissingSetting:
			console.error(`${failure.setting} must be set to a non-empty value.`);
			Deno.exit(1);
	}
}
