import { assert, assertEquals, assertInstanceOf } from "@std/assert";
import { ok } from "neverthrow";

import { buildDenoDeployArguments, parseDenoDeployTarget } from "./_deno.ts";
import { DeploymentConfigFailureReason, DeploymentSetting } from "./_target.ts";

Deno.test("parseDenoDeployTarget normalizes the configured organization and application", () => {
	assertEquals(
		parseDenoDeployTarget({
			DENO_DEPLOY_ORG: " example-org ",
			DENO_DEPLOY_APP: " example-app ",
		}),
		ok({
			org: "example-org",
			app: "example-app",
		}),
	);
});

Deno.test("parseDenoDeployTarget rejects missing or empty configuration", () => {
	assertMissingSetting(
		parseDenoDeployTarget({ DENO_DEPLOY_APP: "example-app" }),
		DeploymentSetting.DenoDeployOrg,
	);
	assertMissingSetting(
		parseDenoDeployTarget({
			DENO_DEPLOY_ORG: "example-org",
			DENO_DEPLOY_APP: "  ",
		}),
		DeploymentSetting.DenoDeployApp,
	);
});

Deno.test("buildDenoDeployArguments selects the configured production target", () => {
	assertEquals(
		buildDenoDeployArguments({ org: "example-org", app: "example-app" }),
		[
			"deploy",
			"--json",
			"--non-interactive",
			"--org",
			"example-org",
			"--app",
			"example-app",
			"--prod",
			"--config",
			"deno.jsonc",
			".",
		],
	);
});

function assertMissingSetting(
	targetResult: ReturnType<typeof parseDenoDeployTarget>,
	setting: DeploymentSetting,
): void {
	assert(targetResult.isErr());
	assertEquals(targetResult.error.reason, DeploymentConfigFailureReason.MissingSetting);
	assertEquals(targetResult.error.setting, setting);
	assertInstanceOf(targetResult.error.trace, Error);
	assert(typeof targetResult.error.trace.stack === "string");
	assertEquals(targetResult.error.context, []);
}
