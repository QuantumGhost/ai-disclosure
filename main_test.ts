import { assertEquals } from "@std/assert";

Deno.test("stdio MCP server starts from the root entry point", async () => {
	const command = new Deno.Command("deno", {
		args: ["run", "--allow-env", "--allow-read", "main.ts"],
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
