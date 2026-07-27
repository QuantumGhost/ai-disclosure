import { assertEquals } from "@std/assert";

const DEPLOYMENT_ENVIRONMENT_NAMES = [
	"CLOUDFLARE_WORKER_NAME",
	"DENO_DEPLOY_APP",
	"DENO_DEPLOY_ORG",
] as const;

Deno.test("Deno Deploy command reports missing target configuration before spawning", async () => {
	const output = await runDeploymentCommand("src/deploy/deno_command.ts");

	assertEquals(output.code, 1);
	assertEquals(output.stderr, "DENO_DEPLOY_ORG must be set to a non-empty value.\n");
});

Deno.test("Cloudflare command reports missing target configuration before spawning", async () => {
	const output = await runDeploymentCommand("src/deploy/cloudflare_command.ts");

	assertEquals(output.code, 1);
	assertEquals(output.stderr, "CLOUDFLARE_WORKER_NAME must be set to a non-empty value.\n");
});

async function runDeploymentCommand(modulePath: string): Promise<{ code: number; stderr: string }> {
	const environment = Deno.env.toObject();
	for (const name of DEPLOYMENT_ENVIRONMENT_NAMES) {
		delete environment[name];
	}
	const output = await new Deno.Command(Deno.execPath(), {
		args: ["run", "--allow-env", "--allow-run=deno", modulePath],
		clearEnv: true,
		env: environment,
		stdout: "null",
		stderr: "piped",
	}).output();

	return {
		code: output.code,
		stderr: new TextDecoder().decode(output.stderr),
	};
}
