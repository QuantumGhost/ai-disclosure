import { assert, assertEquals, assertInstanceOf } from "@std/assert";
import { ok } from "neverthrow";

import { buildCloudflareDeployArguments, parseCloudflareDeployTarget } from "./_cloudflare.ts";
import { DeploymentConfigFailureReason, DeploymentSetting } from "./_target.ts";

Deno.test("parseCloudflareDeployTarget normalizes the configured Worker name", () => {
	assertEquals(
		parseCloudflareDeployTarget({ CLOUDFLARE_WORKER_NAME: " example-worker " }),
		ok({ workerName: "example-worker" }),
	);
});

Deno.test("parseCloudflareDeployTarget rejects a missing or empty Worker name", () => {
	assertMissingSetting(
		parseCloudflareDeployTarget({}),
		DeploymentSetting.CloudflareWorkerName,
	);
	assertMissingSetting(
		parseCloudflareDeployTarget({ CLOUDFLARE_WORKER_NAME: "  " }),
		DeploymentSetting.CloudflareWorkerName,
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

function assertMissingSetting(
	targetResult: ReturnType<typeof parseCloudflareDeployTarget>,
	setting: DeploymentSetting,
): void {
	assert(targetResult.isErr());
	assertEquals(targetResult.error.reason, DeploymentConfigFailureReason.MissingSetting);
	assertEquals(targetResult.error.setting, setting);
	assertInstanceOf(targetResult.error.trace, Error);
	assert(typeof targetResult.error.trace.stack === "string");
	assertEquals(targetResult.error.context, []);
}
