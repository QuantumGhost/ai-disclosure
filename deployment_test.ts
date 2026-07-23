import { assertEquals, assertStringIncludes } from "@std/assert";

Deno.test("deployment manifests invoke the shared hosted adapters without embedded secrets", async () => {
	const denoConfig = await Deno.readTextFile("deno.jsonc");
	const wranglerConfig = JSON.parse(await Deno.readTextFile("wrangler.jsonc"));
	const dockerfile = await Deno.readTextFile("Dockerfile");
	const systemdService = await Deno.readTextFile("deploy/systemd/ai-disclosure-mcp.service");
	const caddyConfig = await Deno.readTextFile("deploy/caddy/Caddyfile");
	const workflow = await Deno.readTextFile(".github/workflows/deploy-hosted.yml");

	assertStringIncludes(denoConfig, '"mcp:http": "deno run --allow-env --allow-net hosted.ts"');
	assertStringIncludes(denoConfig, "--app ai-disclosure-mcp");
	assertStringIncludes(denoConfig, '"runtime": {\n\t\t\t"entrypoint": "hosted.ts"\n\t\t}');
	assertStringIncludes(
		denoConfig,
		'"deploy:cloudflare": "deno run --node-modules-dir=auto -A npm:wrangler@^4.33.2 deploy --config wrangler.jsonc"',
	);
	assertStringIncludes(
		denoConfig,
		'"smoke:codex": "deno run --allow-env --allow-net --allow-run=codex --allow-read=temp/codex scripts/codex_hosted_smoke.ts"',
	);
	assertEquals(wranglerConfig.name, "ai-disclosure-mcp");
	assertEquals(wranglerConfig.main, "cloudflare/worker.ts");
	assertEquals(wranglerConfig.workers_dev, true);
	assertStringIncludes(dockerfile, 'CMD ["deno", "run", "--allow-env", "--allow-net", "hosted.ts"]');
	assertStringIncludes(dockerfile, "CMD deno eval \"const response = await fetch('http://127.0.0.1:8000/readyz')");
	assertEquals(dockerfile.includes("deno eval --allow-net"), false);
	assertStringIncludes(systemdService, "EnvironmentFile=/etc/ai-disclosure-mcp/environment");
	assertStringIncludes(systemdService, "ExecStart=/usr/bin/deno run --allow-env --allow-net hosted.ts");
	assertStringIncludes(systemdService, "KillSignal=SIGTERM");
	assertStringIncludes(caddyConfig, "reverse_proxy 127.0.0.1:8000");
	assertStringIncludes(workflow, "deno task deploy:deno");
	assertStringIncludes(workflow, "deno task deploy:cloudflare");

	const serializedManifests = JSON.stringify({
		denoConfig,
		wranglerConfig,
		dockerfile,
		systemdService,
		caddyConfig,
		workflow,
	});
	assertEquals(serializedManifests.includes("test-token-with-at-least"), false);
	assertEquals(/MCP_AUTH_TOKEN\s*[:=]\s*["'][^$]/.test(serializedManifests), false);
});
