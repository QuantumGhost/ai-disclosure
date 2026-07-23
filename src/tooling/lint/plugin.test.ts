import { assertEquals } from "@std/assert";

import plugin from "./plugin.ts";

function lint(source: string): Deno.lint.Diagnostic[] {
	return Deno.lint.runPlugin(plugin, "fixture.ts", source);
}

function diagnosticIds(source: string): string[] {
	return lint(source).map((diagnostic) => diagnostic.id);
}

Deno.test("custom rules reject the object type and unsafe assertions", () => {
	assertEquals(
		diagnosticIds([
			"type Payload = object;",
			"const asserted = externalValue as Payload;",
			"const angled = <Payload> externalValue;",
		].join("\n")),
		[
			"ai-disclosure/no-object-type",
			"ai-disclosure/no-unsafe-type-assertion",
			"ai-disclosure/no-unsafe-type-assertion",
		],
	);
});

Deno.test("custom rules allow const assertions, satisfies, Zod objects, and runtime object guards", () => {
	assertEquals(
		diagnosticIds([
			'import { z } from "zod";',
			'const literal = { mode: "safe" } as const;',
			'const checked = { mode: "safe" } satisfies { mode: string };',
			"const InputSchema = z.object({ mode: z.string() });",
			'const isObject = typeof checked === "object" && checked !== null;',
		].join("\n")),
		[],
	);
});

Deno.test("built-in assertion and broad-type rules do not receive duplicate custom diagnostics", () => {
	assertEquals(
		diagnosticIds([
			"const explicitAny: any = externalValue;",
			"const boxedObject: Object = {};",
			"const required = optionalValue!;",
		].join("\n")),
		[],
	);
});

Deno.test("unknown inputs are allowed when their first use is a concrete schema parse", () => {
	assertEquals(
		diagnosticIds([
			"function parseExternal(input: unknown) {",
			"  return InputSchema.parse(input);",
			"}",
			"function safeParseExternal(input: unknown) {",
			"  return InputSchema.safeParse(input);",
			"}",
		].join("\n")),
		[],
	);
});

Deno.test("unknown is rejected from internal contracts, propagation, assertions, and broad schemas", () => {
	const ids = diagnosticIds([
		"type ReusableAlias = unknown;",
		"type Model = { field: unknown };",
		"export interface Contract { field: unknown; }",
		"export function returnsUnknown(): unknown { return externalValue; }",
		"const container: Array<unknown> = [];",
		"const asserted = externalValue as unknown;",
		"function propagate(input: unknown) { return consume(input); }",
		"const BroadSchema = z.unknown();",
	].join("\n"));

	assertEquals(
		ids.filter((id) => id === "ai-disclosure/no-unvalidated-unknown"),
		Array(8).fill("ai-disclosure/no-unvalidated-unknown"),
	);
});

Deno.test("decoded JSON is allowed only inside a direct schema parse", () => {
	assertEquals(
		diagnosticIds([
			"const parsed = InputSchema.parse(JSON.parse(text));",
			"const checked = InputSchema.safeParse(JSON.parse(text));",
			"const responseBody = ResponseSchema.parse(await response.json());",
			"try {",
			"  const guarded = InputSchema.parse(JSON.parse(text));",
			"} catch (error) {",
			"  if (!(error instanceof SyntaxError)) throw error;",
			"}",
		].join("\n")),
		[],
	);

	const ids = diagnosticIds([
		"const parsed = JSON.parse(text);",
		"InputSchema.parse(parsed);",
		"const responseBody = await response.json();",
		"ResponseSchema.parse(responseBody);",
	].join("\n"));
	assertEquals(
		ids.filter((id) => id === "ai-disclosure/require-validated-json"),
		Array(2).fill("ai-disclosure/require-validated-json"),
	);
});

Deno.test("type-safety ignore comments are rejected", () => {
	const ids = diagnosticIds([
		"// deno-lint-ignore ai-disclosure/no-unsafe-type-assertion",
		"const asserted = externalValue as Payload;",
		"// deno-lint-ignore no-explicit-any",
		"const explicitAny: any = externalValue;",
		"// deno-lint-ignore ai-disclosure/no-type-safety-ignore",
		"const recursiveEscape = externalValue as Payload;",
		"// @ts-expect-error",
		"const checkerEscape: string = externalValue;",
	].join("\n"));

	assertEquals(
		ids.filter((id) => id === "ai-disclosure/no-type-safety-ignore"),
		Array(4).fill("ai-disclosure/no-type-safety-ignore"),
	);
});
