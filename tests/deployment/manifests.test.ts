import { assertEquals, assertStringIncludes } from "@std/assert";
import { z } from "zod";

const EXPECTED_AUTH_MODE = "none";

const DenoConfigSchema = z.object({
	deploy: z.object({
		runtime: z.object({
			entrypoint: z.literal("serverless.ts"),
		}).strict(),
		org: z.literal("quantumghost"),
		app: z.literal("ai-disclosure-mcp"),
	}).passthrough(),
}).passthrough();

const WranglerConfigSchema = z.object({
	main: z.string(),
	workers_dev: z.boolean(),
	vars: z.object({
		AUTH_MODE: z.literal(EXPECTED_AUTH_MODE),
	}).passthrough(),
}).passthrough();

Deno.test("contributor guidance shares the explicit-error policy without Node compatibility", async () => {
	const contributorGuidance = await Deno.readTextFile("CONTRIBUTING.md");
	const wranglerConfig = WranglerConfigSchema.parse(JSON.parse(await Deno.readTextFile("wrangler.jsonc")));

	assertEquals(await Deno.readLink("AGENTS.md"), "CONTRIBUTING.md");
	assertStringIncludes(contributorGuidance, "ResultAsync");
	assertStringIncludes(contributorGuidance, "unknown exceptions");
	assertEquals(JSON.stringify(wranglerConfig).includes("nodejs_compat"), false);
});

Deno.test("deployment manifests use only the process and serverless entrypoints without embedded secrets", async () => {
	const denoConfigText = await Deno.readTextFile("deno.jsonc");
	const denoConfig = DenoConfigSchema.parse(JSON.parse(denoConfigText));
	const wranglerConfig = WranglerConfigSchema.parse(JSON.parse(await Deno.readTextFile("wrangler.jsonc")));
	const dockerfile = await Deno.readTextFile("Dockerfile");
	const systemdService = await Deno.readTextFile("deploy/systemd/ai-disclosure-mcp.service");
	const caddyConfig = await Deno.readTextFile("deploy/caddy/Caddyfile");
	const workflow = await Deno.readTextFile(".github/workflows/deploy-hosted.yml");

	assertStringIncludes(denoConfigText, '"mcp": "deno run --allow-env --allow-read main.ts stdio"');
	assertStringIncludes(denoConfigText, '"mcp:http": "deno run --allow-env --allow-net main.ts serve"');
	assertStringIncludes(
		denoConfigText,
		'"deploy:deno": "deno run --allow-env=DENO_DEPLOY_ORG,DENO_DEPLOY_APP --allow-run=deno src/deploy/deno_command.ts"',
	);
	assertEquals(denoConfig.deploy.org, "quantumghost");
	assertEquals(denoConfig.deploy.app, "ai-disclosure-mcp");
	assertEquals(denoConfig.deploy.runtime.entrypoint, "serverless.ts");
	assertStringIncludes(
		denoConfigText,
		'"deploy:cloudflare": "deno run --allow-env=CLOUDFLARE_WORKER_NAME --allow-run=deno src/deploy/cloudflare_command.ts"',
	);
	assertStringIncludes(
		denoConfigText,
		'"smoke:codex": "deno run --allow-env --allow-net --allow-run=codex --allow-read=temp/codex src/smoke/codex.ts"',
	);
	assertEquals("name" in wranglerConfig, false);
	assertEquals(wranglerConfig.main, "serverless.ts");
	assertEquals(wranglerConfig.workers_dev, true);
	assertEquals(wranglerConfig.vars.AUTH_MODE, EXPECTED_AUTH_MODE);
	assertStringIncludes(dockerfile, 'CMD ["deno", "run", "--allow-env", "--allow-net", "main.ts", "serve"]');
	assertStringIncludes(dockerfile, "CMD deno eval \"const response = await fetch('http://127.0.0.1:8000/readyz')");
	assertEquals(dockerfile.includes("deno eval --allow-net"), false);
	assertStringIncludes(systemdService, "EnvironmentFile=/etc/ai-disclosure-mcp/environment");
	assertStringIncludes(systemdService, "ExecStart=/usr/bin/deno run --allow-env --allow-net main.ts serve");
	assertStringIncludes(systemdService, "KillSignal=SIGTERM");
	assertStringIncludes(caddyConfig, "reverse_proxy 127.0.0.1:8000");
	assertStringIncludes(workflow, "deno task deploy:deno");
	assertStringIncludes(workflow, "DENO_DEPLOY_ORG: ${{ vars.DENO_DEPLOY_ORG }}");
	assertStringIncludes(workflow, "DENO_DEPLOY_APP: ${{ vars.DENO_DEPLOY_APP }}");
	assertStringIncludes(workflow, "deno task deploy:cloudflare");
	assertStringIncludes(workflow, "CLOUDFLARE_WORKER_NAME: ${{ vars.CLOUDFLARE_WORKER_NAME }}");

	const rootTypeScriptFiles = [];
	for await (const entry of Deno.readDir(".")) {
		if (entry.isFile && entry.name.endsWith(".ts")) {
			rootTypeScriptFiles.push(entry.name);
		}
	}
	rootTypeScriptFiles.sort();
	assertEquals(rootTypeScriptFiles, ["main.ts", "serverless.ts"]);

	const serializedManifests = JSON.stringify({
		denoConfig: denoConfigText,
		wranglerConfig,
		dockerfile,
		systemdService,
		caddyConfig,
		workflow,
	});
	assertEquals(serializedManifests.includes("test-token-with-at-least"), false);
	assertEquals(/MCP_AUTH_TOKEN\s*[:=]\s*["'][^$]/.test(serializedManifests), false);
	assertEquals(serializedManifests.includes("JWT_SECRET"), false);
	assertEquals(serializedManifests.includes("MCP_RATE_LIMIT_"), false);
	assertEquals(serializedManifests.includes('"entrypoint": "hosted.ts"'), false);
	assertEquals(serializedManifests.includes("cloudflare/worker.ts"), false);
});
