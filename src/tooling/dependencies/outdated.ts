import { formatWranglerFreshness, parseWranglerDeclaredVersion, WranglerRegistrySchema } from "./_audit.ts";

const WRANGLER_REGISTRY_URL = "https://registry.npmjs.org/wrangler/latest";

if (import.meta.main) {
	const declaredVersion = parseWranglerDeclaredVersion(await Deno.readTextFile("deno.jsonc"));
	const response = await fetch(WRANGLER_REGISTRY_URL);
	if (!response.ok) {
		throw new Error("Wrangler registry request failed.");
	}
	const latestVersion = WranglerRegistrySchema.parse(await response.json()).version;
	console.log(formatWranglerFreshness(declaredVersion, latestVersion));
}
