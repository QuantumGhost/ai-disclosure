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

Deno.test("stdio MCP server starts under Deno", async () => {
	const command = new Deno.Command("deno", {
		args: ["run", "--allow-env", "--allow-read", "src/main.ts"],
		stdin: "piped",
		stdout: "piped",
		stderr: "piped",
		env: {
			CODEX_MODEL: "gpt-5-codex",
			CODEX_REASONING_LEVEL: "high",
		},
	});
	const child = command.spawn();
	const writer = child.stdin.getWriter();
	await writer.close();

	const output = await child.output();
	const stderrText = new TextDecoder().decode(output.stderr);

	assertEquals(output.code, 0, stderrText);
});
