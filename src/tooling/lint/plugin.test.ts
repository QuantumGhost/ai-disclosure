import { assertEquals } from "@std/assert";
import { fromFileUrl, join } from "@std/path";

import plugin from "./plugin.ts";

const REPOSITORY_ROOT = fromFileUrl(new URL("../../../", import.meta.url));

function lint(source: string, filename = "fixture.ts"): Deno.lint.Diagnostic[] {
	return Deno.lint.runPlugin(plugin, filename, source);
}

function diagnosticIds(source: string, filename?: string): string[] {
	return lint(source, filename).map((diagnostic) => diagnostic.id);
}

const PRIVATE_IMPORT_RULE_ID = "ai-disclosure/no-cross-package-private-import";

function privateImportDiagnostics(source: string, filename: string): Deno.lint.Diagnostic[] {
	return lint(source, filename).filter((diagnostic) => diagnostic.id === PRIVATE_IMPORT_RULE_ID);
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

Deno.test("private imports stay within the owning directory tree", () => {
	assertEquals(
		privateImportDiagnostics(
			'import { authenticate } from "./_auth.ts";',
			join(REPOSITORY_ROOT, "src", "hosted", "handler.ts"),
		),
		[],
	);
	assertEquals(
		privateImportDiagnostics(
			'import { readClaims } from "./_claims.ts";',
			join(REPOSITORY_ROOT, "src", "hosted", "auth", "handler.ts"),
		),
		[],
	);
	assertEquals(
		privateImportDiagnostics(
			'import { authenticate } from "../hosted/_auth.ts";',
			join(REPOSITORY_ROOT, "src", "process", "main.ts"),
		).map((diagnostic) => diagnostic.id),
		[PRIVATE_IMPORT_RULE_ID],
	);
	assertEquals(
		privateImportDiagnostics(
			'import { readClaims } from "./auth/_claims.ts";',
			join(REPOSITORY_ROOT, "src", "hosted", "handler.ts"),
		).map((diagnostic) => diagnostic.id),
		[PRIVATE_IMPORT_RULE_ID],
	);
});

Deno.test("public package modules cannot re-export private modules", () => {
	const filename = join(REPOSITORY_ROOT, "src", "hosted", "deno.ts");

	assertEquals(
		privateImportDiagnostics(
			'export { authenticate } from "./_auth.ts";',
			filename,
		).map((diagnostic) => diagnostic.id),
		[PRIVATE_IMPORT_RULE_ID],
	);
	assertEquals(
		privateImportDiagnostics(
			'export * from "./_auth.ts";',
			filename,
		).map((diagnostic) => diagnostic.id),
		[PRIVATE_IMPORT_RULE_ID],
	);
});

Deno.test("private package modules can re-export private modules", () => {
	assertEquals(
		privateImportDiagnostics(
			[
				'export { authenticate } from "./_auth.ts";',
				'export * from "./_auth.ts";',
			].join("\n"),
			join(REPOSITORY_ROOT, "src", "hosted", "_mod.ts"),
		),
		[],
	);
});

Deno.test("percent-encoded private module paths are enforced", () => {
	assertEquals(
		privateImportDiagnostics(
			'import { authenticate } from "../hosted/%5Fauth.ts";',
			join(REPOSITORY_ROOT, "src", "process", "main.ts"),
		).map((diagnostic) => diagnostic.id),
		[PRIVATE_IMPORT_RULE_ID],
	);
});

Deno.test("query and hash text cannot manufacture private module paths", () => {
	assertEquals(
		privateImportDiagnostics(
			[
				'import queried from "../hosted/public.ts?redirect=../_auth.ts";',
				'import hashed from "../hosted/public.ts#fragment/../_auth.ts";',
			].join("\n"),
			join(REPOSITORY_ROOT, "src", "process", "main.ts"),
		),
		[],
	);
});

Deno.test("private boundaries cover static imports, re-exports, and literal dynamic imports", () => {
	const diagnostics = privateImportDiagnostics(
		[
			'import type { AuthContext } from "../hosted/_auth.ts";',
			'type AuthModule = import("../hosted/_auth.ts");',
			'export { authenticate } from "../hosted/_auth.ts";',
			'export type { AuthContext as Context } from "../hosted/_auth.ts";',
			'export * from "../hosted/_auth.ts";',
			'const authModule = import("../hosted/_auth.ts");',
		].join("\n"),
		join(REPOSITORY_ROOT, "src", "process", "main.ts"),
	);

	assertEquals(
		diagnostics.map((diagnostic) => diagnostic.id),
		Array(6).fill(PRIVATE_IMPORT_RULE_ID),
	);
});

Deno.test("unit tests retain package ownership while root integration tests are excluded", () => {
	assertEquals(
		privateImportDiagnostics(
			'import { authenticate } from "./_auth.ts";',
			join(REPOSITORY_ROOT, "src", "hosted", "auth.test.ts"),
		),
		[],
	);
	assertEquals(
		privateImportDiagnostics(
			'import { authenticate } from "../hosted/_auth.ts";',
			join(REPOSITORY_ROOT, "src", "process", "main.test.ts"),
		).map((diagnostic) => diagnostic.id),
		[PRIVATE_IMPORT_RULE_ID],
	);
	assertEquals(
		privateImportDiagnostics(
			[
				'import { authenticate } from "../../src/hosted/_auth.ts";',
				'export * from "../../src/process/_mode.ts";',
			].join("\n"),
			join(REPOSITORY_ROOT, "tests", "runtime", "hosted.test.ts"),
		),
		[],
	);
});

Deno.test("external and non-literal dynamic imports are ignored", () => {
	assertEquals(
		privateImportDiagnostics(
			[
				'import packageValue from "package/_private.ts";',
				'import npmValue from "npm:package/_private.ts";',
				'import jsrValue from "jsr:@scope/package/_private.ts";',
				'import httpValue from "https://example.com/_private.ts";',
				'import publicModule from "../hosted/public.ts";',
				'const moduleName = "../hosted/_auth.ts";',
				"const dynamicModule = import(moduleName);",
			].join("\n"),
			join(REPOSITORY_ROOT, "src", "process", "main.ts"),
		),
		[],
	);
});

Deno.test("private import diagnostics identify the target and owner", () => {
	const diagnostics = privateImportDiagnostics(
		'import { authenticate } from "../hosted/_auth.ts";',
		join(REPOSITORY_ROOT, "src", "process", "main.ts"),
	);
	const privateTarget = join(REPOSITORY_ROOT, "src", "hosted", "_auth.ts");
	const owningDirectory = join(REPOSITORY_ROOT, "src", "hosted");

	assertEquals(diagnostics.length, 1);
	assertEquals(diagnostics[0]?.message, `Private module "${privateTarget}" belongs to "${owningDirectory}".`);
	assertEquals(
		diagnostics[0]?.hint,
		`Import the owning package's public interface or move package-local code beneath "${owningDirectory}".`,
	);
});
