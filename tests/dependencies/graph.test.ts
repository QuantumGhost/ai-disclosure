import { assertEquals } from "@std/assert";
import { z } from "zod";

const EXPECTED_DIRECT_VERSIONS = {
	"@modelcontextprotocol/client": "^2.0.0",
	"@modelcontextprotocol/client/stdio": "^2.0.0",
	"@modelcontextprotocol/server": "^2.0.0",
	"@modelcontextprotocol/server/stdio": "^2.0.0",
	"@std/assert": "^1.0.19",
	"@std/assert/": "^1.0.19",
	"@std/path": "^1.1.6",
	"jose": "^6.2.4",
	"neverthrow": "^8.2.0",
	"zod": "^4.4.3",
} as const;

const SUPPORTED_ENTRYPOINTS = [
	"main.ts",
	"serverless.ts",
	"src/deploy/cloudflare_command.ts",
	"src/deploy/deno_command.ts",
	"src/evaluation/model_context_tool_selection.ts",
	"src/smoke/hosted.ts",
	"src/smoke/codex.ts",
	"src/smoke/plugin.ts",
	"src/tooling/dependencies/outdated.ts",
	"src/tooling/lint/plugin.ts",
] as const;

const DenoConfigSchema = z.object({
	imports: z.record(z.string(), z.string()),
	tasks: z.object({ wrangler: z.string() }).passthrough(),
});
const DenoInfoSchema = z.object({
	modules: z.array(z.object({ specifier: z.string() }).passthrough()),
	npmPackages: z.record(
		z.string(),
		z.object({
			name: z.string(),
			version: z.string(),
		}).passthrough(),
	),
}).passthrough();

Deno.test("direct dependency intent is centralized at the reviewed stable snapshot", async () => {
	const config = DenoConfigSchema.parse(JSON.parse(await Deno.readTextFile("deno.jsonc")));
	const declaredVersions = Object.fromEntries(
		Object.entries(config.imports).map(([alias, specifier]) => [alias, declaredCompatibleVersion(specifier)]),
	);
	assertEquals(declaredVersions, EXPECTED_DIRECT_VERSIONS);
	assertEquals(declaredCompatibleVersion(config.tasks.wrangler), "^4.115.0");
});

Deno.test("supported entrypoint graphs preserve the split MCP v2 and single Zod 4 invariants", async () => {
	const packageVersions = new Map<string, Set<string>>();
	for (const entrypoint of SUPPORTED_ENTRYPOINTS) {
		const output = await new Deno.Command(Deno.execPath(), {
			args: ["info", "--json", "--frozen", "--no-remote", entrypoint],
			stdout: "piped",
			stderr: "piped",
		}).output();
		assertEquals(output.code, 0, new TextDecoder().decode(output.stderr));

		const info = DenoInfoSchema.parse(JSON.parse(new TextDecoder().decode(output.stdout)));
		for (const packageValue of Object.values(info.npmPackages)) {
			const versions = packageVersions.get(packageValue.name) ?? new Set<string>();
			versions.add(packageValue.version);
			packageVersions.set(packageValue.name, versions);
		}
	}

	assertEquals(packageVersions.get("@modelcontextprotocol/server"), new Set(["2.0.0"]));
	assertEquals(packageVersions.get("@modelcontextprotocol/client"), new Set(["2.0.0"]));
	assertEquals(packageVersions.has("@modelcontextprotocol/sdk"), false);
	assertEquals(packageVersions.get("zod"), new Set(["4.4.3"]));
});

function declaredCompatibleVersion(specifier: string): string {
	const versionSeparator = specifier.lastIndexOf("@");
	const pathSeparator = specifier.indexOf("/", versionSeparator);
	const versionEnd = pathSeparator === -1 ? specifier.length : pathSeparator;
	return specifier.slice(versionSeparator + 1, versionEnd);
}
