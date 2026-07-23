import { buildDenoDeployArguments, parseDenoDeployTarget } from "./_deno.ts";

const target = parseDenoDeployTarget({
	DENO_DEPLOY_ORG: Deno.env.get("DENO_DEPLOY_ORG"),
	DENO_DEPLOY_APP: Deno.env.get("DENO_DEPLOY_APP"),
});
const command = new Deno.Command("deno", {
	args: buildDenoDeployArguments(target),
	stdin: "inherit",
	stdout: "inherit",
	stderr: "inherit",
});
const status = await command.spawn().status;

if (!status.success) {
	Deno.exit(status.code);
}
