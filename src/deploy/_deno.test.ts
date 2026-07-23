import { assertEquals, assertThrows } from "@std/assert";

import { buildDenoDeployArguments, parseDenoDeployTarget } from "./_deno.ts";

Deno.test("parseDenoDeployTarget normalizes the configured organization and application", () => {
	assertEquals(
		parseDenoDeployTarget({
			DENO_DEPLOY_ORG: " example-org ",
			DENO_DEPLOY_APP: " example-app ",
		}),
		{
			org: "example-org",
			app: "example-app",
		},
	);
});

Deno.test("parseDenoDeployTarget rejects missing or empty configuration", () => {
	assertThrows(
		() => parseDenoDeployTarget({ DENO_DEPLOY_APP: "example-app" }),
		Error,
		"DENO_DEPLOY_ORG must be set to a non-empty value.",
	);
	assertThrows(
		() =>
			parseDenoDeployTarget({
				DENO_DEPLOY_ORG: "example-org",
				DENO_DEPLOY_APP: "  ",
			}),
		Error,
		"DENO_DEPLOY_APP must be set to a non-empty value.",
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
