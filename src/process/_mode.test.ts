import { assertEquals } from "@std/assert";
import { err, ok } from "neverthrow";

import { parseProcessMode, ProcessMode, ProcessModeFailureKind } from "./_mode.ts";

Deno.test("process mode defaults to stdio and accepts each explicit mode", () => {
	assertEquals(parseProcessMode([]), ok(ProcessMode.Stdio));
	assertEquals(parseProcessMode([ProcessMode.Stdio]), ok(ProcessMode.Stdio));
	assertEquals(parseProcessMode([ProcessMode.Serve]), ok(ProcessMode.Serve));
});

Deno.test("process mode rejects unsupported or extra arguments with usage", () => {
	for (const args of [["unsupported"], ["stdio", "extra"]]) {
		assertEquals(parseProcessMode(args), err({ kind: ProcessModeFailureKind.Usage }));
	}
});
