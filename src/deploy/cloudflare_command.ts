import { buildCloudflareDeployArguments, parseCloudflareDeployTarget } from "./_cloudflare.ts";

const target = parseCloudflareDeployTarget({
	CLOUDFLARE_WORKER_NAME: Deno.env.get("CLOUDFLARE_WORKER_NAME"),
});
const command = new Deno.Command("deno", {
	args: buildCloudflareDeployArguments(target),
	stdin: "inherit",
	stdout: "inherit",
	stderr: "inherit",
});
const status = await command.spawn().status;

if (!status.success) {
	Deno.exit(status.code);
}
