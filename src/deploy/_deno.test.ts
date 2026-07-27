import { assertEquals } from "@std/assert";
import { err, ok } from "neverthrow";

import { buildDenoDeployArguments, parseDenoDeployTarget } from "./_deno.ts";
import { DeploymentConfigFailureKind, DeploymentSetting } from "./_target.ts";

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
	assertEquals(
		parseDenoDeployTarget({ DENO_DEPLOY_APP: "example-app" }),
		err({
			kind: DeploymentConfigFailureKind.MissingSetting,
			setting: DeploymentSetting.DenoDeployOrg,
		}),
	);
	assertEquals(
		parseDenoDeployTarget({
			DENO_DEPLOY_ORG: "example-org",
			DENO_DEPLOY_APP: "  ",
		}),
		err({
			kind: DeploymentConfigFailureKind.MissingSetting,
			setting: DeploymentSetting.DenoDeployApp,
		}),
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
