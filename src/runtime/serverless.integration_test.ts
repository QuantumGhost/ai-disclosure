import { assertEquals, assertStringIncludes } from "@std/assert";

Deno.test("importing the serverless entrypoint has no listener or process side effect", async () => {
	const output = await new Deno.Command("deno", {
		args: ["eval", 'await import("./serverless.ts"); console.log("imported");'],
		stdout: "piped",
		stderr: "piped",
	}).output();

	assertEquals(output.code, 0, new TextDecoder().decode(output.stderr));
	assertStringIncludes(new TextDecoder().decode(output.stdout), "imported");
});
