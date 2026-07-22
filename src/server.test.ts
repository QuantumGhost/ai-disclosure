import { assertEquals } from "@std/assert";

import { buildModelContextToolResponse } from "./server.ts";
import type { ModelContext } from "./context.ts";

Deno.test("buildModelContextToolResponse preserves audit fields", () => {
	const modelContext: ModelContext = {
		status: "unknown",
		model: "gpt-5-codex",
		reasoningLevel: null,
		source: "env:CODEX_MODEL",
		reason: "Codex context did not include a reasoning level.",
	};

	assertEquals(buildModelContextToolResponse(modelContext), {
		content: [
			{
				type: "text",
				text: JSON.stringify(modelContext, null, 2),
			},
		],
		structuredContent: modelContext,
	});
});
