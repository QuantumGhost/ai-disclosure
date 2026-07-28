import { assert, assertEquals, assertInstanceOf } from "@std/assert";
import { ok } from "neverthrow";

import { parseProcessMode, ProcessMode, ProcessModeFailureReason } from "./_mode.ts";

Deno.test("process mode defaults to stdio and accepts each explicit mode", () => {
	assertEquals(parseProcessMode([]), ok(ProcessMode.Stdio));
	assertEquals(parseProcessMode([ProcessMode.Stdio]), ok(ProcessMode.Stdio));
	assertEquals(parseProcessMode([ProcessMode.Serve]), ok(ProcessMode.Serve));
});

Deno.test("process mode rejects unsupported or extra arguments with usage", () => {
	for (const args of [["unsupported"], ["stdio", "extra"]]) {
		const modeResult = parseProcessMode(args);
		assert(modeResult.isErr());
		assertEquals(modeResult.error.reason, ProcessModeFailureReason.Usage);
		assertInstanceOf(modeResult.error.trace, Error);
		assert(typeof modeResult.error.trace.stack === "string");
		assertEquals(modeResult.error.context, []);
	}
});
