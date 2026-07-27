import { assertEquals } from "@std/assert";
import { err, ok } from "neverthrow";

import { buildCloudflareDeployArguments, parseCloudflareDeployTarget } from "./_cloudflare.ts";
import { DeploymentConfigFailureKind, DeploymentSetting } from "./_target.ts";

Deno.test("parseCloudflareDeployTarget normalizes the configured Worker name", () => {
	assertEquals(
		parseCloudflareDeployTarget({ CLOUDFLARE_WORKER_NAME: " example-worker " }),
		ok({ workerName: "example-worker" }),
	);
});

Deno.test("parseCloudflareDeployTarget rejects a missing or empty Worker name", () => {
	assertEquals(
		parseCloudflareDeployTarget({}),
		err({
			kind: DeploymentConfigFailureKind.MissingSetting,
			setting: DeploymentSetting.CloudflareWorkerName,
		}),
	);
	assertEquals(
		parseCloudflareDeployTarget({ CLOUDFLARE_WORKER_NAME: "  " }),
		err({
			kind: DeploymentConfigFailureKind.MissingSetting,
			setting: DeploymentSetting.CloudflareWorkerName,
		}),
	);
});

Deno.test("buildCloudflareDeployArguments selects the configured Worker", () => {
	assertEquals(
		buildCloudflareDeployArguments({ workerName: "example-worker" }),
		[
			"run",
			"--node-modules-dir=auto",
			"-A",
			"npm:wrangler@^4.33.2",
			"deploy",
			"--name",
			"example-worker",
			"--config",
			"wrangler.jsonc",
		],
	);
});
