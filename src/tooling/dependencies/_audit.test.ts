import { assertEquals, assertThrows } from "@std/assert";

import { formatWranglerFreshness, parseWranglerDeclaredVersion, parseWranglerLatestVersion } from "./_audit.ts";

Deno.test("Wrangler freshness parsing compares the centralized stable declaration with registry metadata", () => {
	assertEquals(
		parseWranglerDeclaredVersion(JSON.stringify({
			tasks: {
				wrangler: "deno run -A npm:wrangler@^1.2.3",
			},
		})),
		"1.2.3",
	);
	assertEquals(parseWranglerLatestVersion({ version: "4.115.0" }), "4.115.0");
	assertEquals(formatWranglerFreshness("4.115.0", "4.115.0"), "wrangler 4.115.0 is current.");
	assertEquals(formatWranglerFreshness("4.115.0", "4.116.0"), "wrangler 4.115.0 -> 4.116.0");
});

Deno.test("Wrangler freshness parsing rejects prerelease and unbounded declarations", () => {
	for (const wranglerTask of ["deno run -A npm:wrangler", "deno run -A npm:wrangler@^4.116.0-rc.1"]) {
		assertThrows(() =>
			parseWranglerDeclaredVersion(JSON.stringify({
				tasks: { wrangler: wranglerTask },
			}))
		);
	}
	assertThrows(() => parseWranglerLatestVersion({ version: "4.116.0-beta.1" }));
});
