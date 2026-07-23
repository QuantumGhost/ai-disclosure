import { assertEquals, assertThrows } from "@std/assert";

import { buildCloudflareDeployArguments, parseCloudflareDeployTarget } from "./_cloudflare.ts";

Deno.test("parseCloudflareDeployTarget normalizes the configured Worker name", () => {
	assertEquals(
		parseCloudflareDeployTarget({ CLOUDFLARE_WORKER_NAME: " example-worker " }),
		{ workerName: "example-worker" },
	);
});

Deno.test("parseCloudflareDeployTarget rejects a missing or empty Worker name", () => {
	assertThrows(
		() => parseCloudflareDeployTarget({}),
		Error,
		"CLOUDFLARE_WORKER_NAME must be set to a non-empty value.",
	);
	assertThrows(
		() => parseCloudflareDeployTarget({ CLOUDFLARE_WORKER_NAME: "  " }),
		Error,
		"CLOUDFLARE_WORKER_NAME must be set to a non-empty value.",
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
