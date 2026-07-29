import { assert, assertEquals } from "@std/assert";
import { z } from "zod";

const FORBIDDEN_PROCESS_DEPENDENCIES = [
	"node:process",
	"node:stream",
	"class StdioServerTransport",
	"@modelcontextprotocol/server/stdio",
] as const;
const WranglerConfigSchema = z.object({
	main: z.string(),
}).passthrough();

Deno.test("Cloudflare bundle excludes process-only dependencies without nodejs_compat", async () => {
	const wranglerConfig = WranglerConfigSchema.parse(JSON.parse(await Deno.readTextFile("wrangler.jsonc")));
	assertEquals(wranglerConfig.main, "serverless.ts");
	assertEquals(JSON.stringify(wranglerConfig).includes("nodejs_compat"), false);

	await Deno.mkdir("./tmp", { recursive: true });
	const bundleDirectory = await Deno.makeTempDir({ dir: "./tmp", prefix: "cloudflare-bundle-" });
	try {
		const bundleEnvironment = Deno.env.toObject();
		delete bundleEnvironment.DENO_COVERAGE_DIR;
		bundleEnvironment.CI = "true";
		bundleEnvironment.WRANGLER_HIDE_BANNER = "true";
		bundleEnvironment.WRANGLER_SEND_METRICS = "false";
		const output = await new Deno.Command("deno", {
			args: [
				"task",
				"wrangler",
				"deploy",
				"--name",
				"example-worker",
				"--dry-run",
				"--outdir",
				bundleDirectory,
				"--config",
				"wrangler.jsonc",
			],
			clearEnv: true,
			env: bundleEnvironment,
			stdout: "piped",
			stderr: "piped",
		}).output();
		assertEquals(output.code, 0, new TextDecoder().decode(output.stderr));

		let bundle = "";
		for await (const entry of Deno.readDir(bundleDirectory)) {
			if (entry.isFile && entry.name.endsWith(".js")) {
				bundle += await Deno.readTextFile(`${bundleDirectory}/${entry.name}`);
			}
		}
		assert(bundle.length > 0, "Wrangler did not emit a JavaScript bundle.");
		for (const dependency of FORBIDDEN_PROCESS_DEPENDENCIES) {
			assertEquals(bundle.includes(dependency), false, `Bundle contains ${dependency}.`);
		}
	} finally {
		await Deno.remove(bundleDirectory, { recursive: true });
	}
});
