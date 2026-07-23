import { assertEquals, assertThrows } from "@std/assert";

import { parseProcessMode, ProcessModeUsageError } from "./process_mode.ts";

Deno.test("process mode defaults to stdio and accepts each explicit mode", () => {
	assertEquals(parseProcessMode([]), "stdio");
	assertEquals(parseProcessMode(["stdio"]), "stdio");
	assertEquals(parseProcessMode(["serve"]), "serve");
});

Deno.test("process mode rejects unsupported or extra arguments with usage", () => {
	for (const args of [["unsupported"], ["stdio", "extra"]]) {
		assertThrows(
			() => parseProcessMode(args),
			ProcessModeUsageError,
			"Usage: deno run [permissions] main.ts [stdio|serve]",
		);
	}
});
