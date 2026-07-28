import { buildDenoDeployArguments, parseDenoDeployTarget } from "./_deno.ts";
import { type DeploymentConfigFailure, DeploymentConfigFailureReason } from "./_target.ts";

const targetResult = parseDenoDeployTarget({
	DENO_DEPLOY_ORG: Deno.env.get("DENO_DEPLOY_ORG"),
	DENO_DEPLOY_APP: Deno.env.get("DENO_DEPLOY_APP"),
});
if (targetResult.isErr()) {
	exitForDeploymentConfigFailure(targetResult.error);
}
const command = new Deno.Command("deno", {
	args: buildDenoDeployArguments(targetResult.value),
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
