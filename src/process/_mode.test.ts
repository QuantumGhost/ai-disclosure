import { assertEquals, assertThrows } from "@std/assert";

import { parseProcessMode, ProcessMode, ProcessModeUsageError } from "./_mode.ts";

Deno.test("process mode defaults to stdio and accepts each explicit mode", () => {
	assertEquals(parseProcessMode([]), ProcessMode.Stdio);
	assertEquals(parseProcessMode([ProcessMode.Stdio]), ProcessMode.Stdio);
	assertEquals(parseProcessMode([ProcessMode.Serve]), ProcessMode.Serve);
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
