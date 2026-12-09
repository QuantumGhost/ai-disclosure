import { describe, expect, it } from "vitest";

import {
	type ArchitectureContext,
	ArchitectureRule,
	type ArchitectureViolation,
	analyzeModules,
	analyzeSourceModule,
	type SourceModule,
} from "./architecture.ts";

const BIOME_TOKEN = ["biome", "ignore"].join("-");

const TS_EXPECT_TOKEN = ["@ts", "expect-error"].join("-");

function moduleOf(filePath: string, text: string): SourceModule {
	return { filePath, text };
}

function analyze(
	filePath: string,
	text: string,
	additionalModules: readonly SourceModule[] = [],
	additionalModulePaths: readonly string[] = [],
): readonly ArchitectureViolation[] {
	const context: ArchitectureContext = {
		modules: [moduleOf(filePath, text), ...additionalModules],
		additionalModulePaths,
	};
	return analyzeModules(context).filter((violation) => violation.filePath === filePath);
}

function rules(violations: readonly ArchitectureViolation[]): readonly ArchitectureRule[] {
	return violations.map((violation) => violation.rule);
}

function stub(path: string): SourceModule {
	return moduleOf(path, "export const stub = 1;\n");
}

describe("private module boundary", () => {
	it("permits a package-private import from inside the owning directory", () => {
		const violations = analyze("src/core/consumer.ts", 'import { value } from "./_helper.ts";\n', [
			stub("src/core/_helper.ts"),
		]);

		expect(violations).toEqual([]);
	});

	it("permits a private module imported through its extensionless specifier", () => {
		const violations = analyze("src/core/consumer.ts", 'import { value } from "./_helper";\n', [
			stub("src/core/_helper.ts"),
		]);

		expect(violations).toEqual([]);
	});

	it("rejects a value import of another package's private module", () => {
		const violations = analyze(
			"scripts/consumer.ts",
			'import { decideInjection } from "../src/adapters/_pipeline.ts";\n',
			[stub("src/adapters/_pipeline.ts")],
		);

		expect(rules(violations)).toEqual([ArchitectureRule.PrivateModuleBoundary]);
	});

	it("rejects an import type of another package's private module", () => {
		const violations = analyze(
			"scripts/consumer.ts",
			'type Decision = import("../src/adapters/_pipeline.ts").HookDecision;\n',
			[stub("src/adapters/_pipeline.ts")],
		);

		expect(rules(violations)).toEqual([ArchitectureRule.PrivateModuleBoundary]);
	});

	it("rejects a named re-export of another package's private module", () => {
		const violations = analyze(
			"scripts/consumer.ts",
			'export { decideInjection } from "../src/adapters/_pipeline.ts";\n',
			[stub("src/adapters/_pipeline.ts")],
		);

		expect(rules(violations)).toEqual([ArchitectureRule.PrivateModuleBoundary]);
	});

	it("rejects an export star of another package's private module", () => {
		const violations = analyze("scripts/consumer.ts", 'export * from "../src/adapters/_pipeline.ts";\n', [
			stub("src/adapters/_pipeline.ts"),
		]);

		expect(rules(violations)).toEqual([ArchitectureRule.PrivateModuleBoundary]);
	});

	it("rejects a literal dynamic import of another package's private module", () => {
		const violations = analyze("scripts/consumer.ts", 'const load = () => import("../src/adapters/_pipeline.ts");\n', [
			stub("src/adapters/_pipeline.ts"),
		]);

		expect(rules(violations)).toEqual([ArchitectureRule.PrivateModuleBoundary]);
	});

	it("rejects a private module imported from a different package directory", () => {
		const violations = analyze(
			"src/adapters/antigravity/consumer.ts",
			'import { helper } from "../../core/_helper.ts";\n',
			[stub("src/core/_helper.ts")],
		);

		expect(rules(violations)).toEqual([ArchitectureRule.PrivateModuleBoundary]);
	});

	it("exempts the integration test tree", () => {
		const violations = analyze(
			"tests/adapters/state.test.ts",
			'import { createDedupeStore } from "../../src/adapters/_state_store.ts";\n',
			[stub("src/adapters/_state_store.ts")],
		);

		expect(violations).toEqual([]);
	});

	it("ignores a private import that resolves outside the repository root", () => {
		const violations = analyze("scripts/consumer.ts", 'import { value } from "../../outside/_helper.ts";\n');

		expect(violations).toEqual([]);
	});

	it("ignores a bare package specifier", () => {
		const violations = analyze("scripts/consumer.ts", 'import { z } from "zod";\n');

		expect(violations).toEqual([]);
	});

	it("ignores a module that is not part of the inspected graph", () => {
		const violations = analyze("scripts/consumer.ts", 'import { value } from "../src/adapters/_pipeline.ts";\n');

		expect(violations).toEqual([]);
	});

	it("recognizes a module path supplied through additionalModulePaths", () => {
		const violations = analyze(
			"scripts/consumer.ts",
			'import { value } from "../src/adapters/_pipeline.ts";\n',
			[],
			["src/adapters/_pipeline.ts"],
		);

		expect(rules(violations)).toEqual([ArchitectureRule.PrivateModuleBoundary]);
	});
});

describe("dependency direction", () => {
	it("permits adapters to depend on the core and result packages", () => {
		const violations = analyze("src/adapters/codex/hook.ts", 'import { decideInjection } from "../_pipeline.ts";\n', [
			stub("src/adapters/_pipeline.ts"),
		]);

		expect(violations).toEqual([]);
	});

	it("rejects core depending on adapters", () => {
		const violations = analyze(
			"src/core/consumer.ts",
			'import { decideInjection } from "../adapters/_pipeline.ts";\n',
			[stub("src/adapters/_pipeline.ts")],
		);

		expect(rules(violations)).toContain(ArchitectureRule.DependencyDirection);
	});

	it("rejects core depending on the evaluation package", () => {
		const violations = analyze("src/core/consumer.ts", 'import { corpus } from "../eval/corpus.ts";\n', [
			stub("src/eval/corpus.ts"),
		]);

		expect(rules(violations)).toContain(ArchitectureRule.DependencyDirection);
	});

	it("rejects result depending on core", () => {
		const violations = analyze("src/result/consumer.ts", 'import { context } from "../core/mod.ts";\n', [
			stub("src/core/mod.ts"),
		]);

		expect(rules(violations)).toEqual([ArchitectureRule.DependencyDirection]);
	});

	it("permits tooling to depend on adapters", () => {
		const violations = analyze(
			"scripts/tool.ts",
			'import { handleCodexHook } from "../src/adapters/codex/hook.ts";\n',
			[stub("src/adapters/codex/hook.ts")],
		);

		expect(violations).toEqual([]);
	});

	it("permits tests to depend on every production package", () => {
		const violations = analyze("tests/tool.test.ts", 'import { parseRecord } from "../src/core/mod.ts";\n', [
			stub("src/core/mod.ts"),
		]);

		expect(violations).toEqual([]);
	});

	it("permits an unknown top-level module to depend on the core", () => {
		const violations = analyze("top-level-module.ts", 'import { parseRecord } from "./src/core/dedupe.ts";\n', [
			stub("src/core/dedupe.ts"),
		]);

		expect(violations).toEqual([]);
	});

	it("rejects the evaluation package depending on tooling", () => {
		const violations = analyze("src/eval/consumer.ts", 'import { parseVersion } from "../../scripts/build.ts";\n', [
			stub("scripts/build.ts"),
		]);

		expect(rules(violations)).toEqual([ArchitectureRule.DependencyDirection]);
	});

	it("rejects the evaluation package depending on the test tree", () => {
		const violations = analyze("src/eval/consumer.ts", 'import { support } from "../../tests/support.ts";\n', [
			stub("tests/support.ts"),
		]);

		expect(rules(violations)).toEqual([ArchitectureRule.DependencyDirection]);
	});

	it("resolves a directory index module for the direction check", () => {
		const violations = analyze("src/core/consumer.ts", 'import { nested } from "../adapters/nested";\n', [
			stub("src/adapters/nested/index.ts"),
		]);

		expect(rules(violations)).toContain(ArchitectureRule.DependencyDirection);
	});
});

describe("core and result I/O purity", () => {
	it("rejects a node builtin imported by the core", () => {
		const violations = analyze("src/core/consumer.ts", 'import { readFile } from "node:fs/promises";\n');

		expect(rules(violations)).toEqual([ArchitectureRule.CoreIoPurity]);
	});

	it("rejects a node builtin imported by the result package", () => {
		const violations = analyze("src/result/consumer.ts", 'import { tmpdir } from "node:os";\n');

		expect(rules(violations)).toEqual([ArchitectureRule.CoreIoPurity]);
	});

	it("permits a node builtin imported by the adapter tree", () => {
		const violations = analyze("src/adapters/state.ts", 'import { readFile } from "node:fs/promises";\n');

		expect(violations).toEqual([]);
	});

	it("rejects process state read inside the core", () => {
		const violations = analyze("src/core/consumer.ts", "const value = process.env.HOME;\n");

		expect(rules(violations)).toEqual([ArchitectureRule.CoreIoPurity]);
	});

	it("rejects process state read inside the result package", () => {
		const violations = analyze("src/result/consumer.ts", "const value = process.getuid;\n");

		expect(rules(violations)).toEqual([ArchitectureRule.CoreIoPurity]);
	});

	it("permits a property named process in the core", () => {
		const violations = analyze("src/core/consumer.ts", "const shape = { process: 1 };\n");

		expect(violations).toEqual([]);
	});

	it("permits process state access in the adapter tree", () => {
		const violations = analyze("src/adapters/state.ts", "const value = process.env.HOME;\n");

		expect(violations).toEqual([]);
	});
});

describe("type constructs", () => {
	it("rejects the lowercase object type", () => {
		const violations = analyze("src/core/consumer.ts", "const value: object = {};\n");

		expect(rules(violations)).toEqual([ArchitectureRule.ObjectType]);
	});

	it("permits a concrete object shape instead of the object keyword", () => {
		const violations = analyze("src/core/consumer.ts", 'const value: { readonly id: string } = { id: "a" };\n');

		expect(violations).toEqual([]);
	});

	it("permits z.object() and a typeof object guard", () => {
		const violations = analyze(
			"src/core/consumer.ts",
			'const schema = z.object({});\nconst isObject = (value: { readonly id: string }) => typeof value === "object";\n',
		);

		expect(violations).toEqual([]);
	});

	it("rejects an as assertion", () => {
		const violations = analyze("src/core/consumer.ts", "const value = raw as string;\n");

		expect(rules(violations)).toEqual([ArchitectureRule.TypeAssertion]);
	});

	it("permits an as const assertion", () => {
		const violations = analyze("src/core/consumer.ts", "const value = { id: 1 } as const;\n");

		expect(violations).toEqual([]);
	});

	it("rejects an angle-bracket assertion", () => {
		const violations = analyze("src/core/consumer.ts", "const value = <string>raw;\n");

		expect(rules(violations)).toEqual([ArchitectureRule.TypeAssertion]);
	});

	it("rejects z.unknown()", () => {
		const violations = analyze("src/core/consumer.ts", "const schema = z.unknown();\n");

		expect(rules(violations)).toEqual([ArchitectureRule.UnknownSchema]);
	});

	it("permits a concrete boundary schema", () => {
		const violations = analyze("src/core/consumer.ts", "const schema = z.string();\n");

		expect(violations).toEqual([]);
	});

	it("rejects an unvalidated JSON.parse result", () => {
		const violations = analyze("src/core/consumer.ts", "const value = JSON.parse(text);\n");

		expect(rules(violations)).toEqual([ArchitectureRule.UnvalidatedJson]);
	});

	it("rejects a JSON.parse result consumed by a non-schema call", () => {
		const violations = analyze("src/core/consumer.ts", "const value = consume(JSON.parse(text));\n");

		expect(rules(violations)).toEqual([ArchitectureRule.UnvalidatedJson]);
	});

	it("rejects a JSON.parse result whose property is read directly", () => {
		const violations = analyze("src/core/consumer.ts", "const value = JSON.parse(text).id;\n");

		expect(rules(violations)).toEqual([ArchitectureRule.UnvalidatedJson]);
	});

	it("permits a JSON.parse result consumed immediately by a named schema parse", () => {
		const violations = analyze("src/core/consumer.ts", "const value = ModelContextSchema.parse(JSON.parse(text));\n");

		expect(violations).toEqual([]);
	});

	it("permits a JSON.parse result consumed through parentheses by a schema safeParse", () => {
		const violations = analyze(
			"src/core/consumer.ts",
			"const value = ModelContextSchema.safeParse((JSON.parse(text)));\n",
		);

		expect(violations).toEqual([]);
	});

	it("rejects a JSON.parse result consumed by a parser whose name lacks the Schema suffix", () => {
		const violations = analyze("src/core/consumer.ts", "const value = parseModelContext(JSON.parse(text));\n");

		expect(rules(violations)).toEqual([ArchitectureRule.UnvalidatedJson]);
	});

	it("permits a JSON.parse result validated by a typed helper's schema parameter", () => {
		const violations = analyze(
			"src/eval/helpers.ts",
			"function parseJsonLine<T>(text: string, schema: Schema<T>): T | null {\n\tconst parsed = schema.safeParse(JSON.parse(text));\n\treturn parsed.success ? parsed.data : null;\n}\n",
		);

		expect(violations).toEqual([]);
	});

	it("still rejects a JSON.parse result validated by an unnamed schema parameter", () => {
		const violations = analyze(
			"src/eval/helpers.ts",
			"function parseJsonLine<T>(text: string, validator: Schema<T>): T | null {\n\tconst parsed = validator.safeParse(JSON.parse(text));\n\treturn parsed.success ? parsed.data : null;\n}\n",
		);

		expect(rules(violations)).toEqual([ArchitectureRule.UnvalidatedJson]);
	});
});

describe("unknown usage", () => {
	it("permits an unknown parameter validated immediately by a schema parse", () => {
		const violations = analyze(
			"src/core/consumer.ts",
			"function parseValue(value: unknown) {\n\treturn ModelContextSchema.parse(value);\n}\n",
		);

		expect(violations).toEqual([]);
	});

	it("permits an unknown parameter validated by a schema safeParse in an arrow function", () => {
		const violations = analyze(
			"src/core/consumer.ts",
			"const parseValue = (value: unknown) => ModelContextSchema.safeParse(value);\n",
		);

		expect(violations).toEqual([]);
	});

	it("rejects an unknown parameter that is never validated", () => {
		const violations = analyze("src/core/consumer.ts", "function parseValue(value: unknown) {\n\treturn value;\n}\n");

		expect(rules(violations)).toEqual([ArchitectureRule.UnknownUsage]);
	});

	it("rejects an unknown parameter validated only under another name", () => {
		const violations = analyze(
			"src/core/consumer.ts",
			"function parseValue(value: unknown) {\n\treturn ModelContextSchema.parse(other);\n}\n",
		);

		expect(rules(violations)).toEqual([ArchitectureRule.UnknownUsage]);
	});

	it("rejects an unknown type alias", () => {
		const violations = analyze("src/core/consumer.ts", "type Payload = unknown;\n");

		expect(rules(violations)).toEqual([ArchitectureRule.UnknownUsage]);
	});

	it("rejects an unknown parameter of a body-less declaration", () => {
		const violations = analyze("src/core/consumer.ts", "declare function parseValue(value: unknown): void;\n");

		expect(rules(violations)).toEqual([ArchitectureRule.UnknownUsage]);
	});

	it("permits an unknown parameter validated inside a method body", () => {
		const violations = analyze(
			"src/core/consumer.ts",
			"const holder = {\n\tparseValue(value: unknown) {\n\t\treturn ModelContextSchema.parse(value);\n\t},\n};\n",
		);

		expect(violations).toEqual([]);
	});

	it("permits an unknown parameter validated inside a setter", () => {
		const violations = analyze(
			"src/core/consumer.ts",
			"class Holder {\n\tset value(next: unknown) {\n\t\tModelContextSchema.parse(next);\n\t}\n}\n",
		);

		expect(violations).toEqual([]);
	});

	it("permits an unknown parameter validated inside a constructor", () => {
		const violations = analyze(
			"src/core/consumer.ts",
			"class Holder {\n\tconstructor(value: unknown) {\n\t\tModelContextSchema.parse(value);\n\t}\n}\n",
		);

		expect(violations).toEqual([]);
	});
});

describe("suppression comments", () => {
	it("rejects a biome suppression directive", () => {
		const text = `// ${BIOME_TOKEN}: lint/suspicious/noExplicitAny\nconst value = 1;\n`;

		const violations = analyze("src/core/consumer.ts", text);

		expect(rules(violations)).toEqual([ArchitectureRule.SuppressionComment]);
		expect(violations[0]?.line).toBe(1);
	});

	it("rejects a TypeScript expect-error directive", () => {
		const text = `// ${TS_EXPECT_TOKEN}\nconst value = 1;\n`;

		const violations = analyze("src/core/consumer.ts", text);

		expect(rules(violations)).toEqual([ArchitectureRule.SuppressionComment]);
	});

	it("reports one violation per suppressed line", () => {
		const text = `// ${BIOME_TOKEN}: lint/style/noNonNullAssertion\nconst value = 1;\n// ${TS_EXPECT_TOKEN}\nconst other = 2;\n`;

		const violations = analyze("src/core/consumer.ts", text);

		expect(rules(violations)).toEqual([ArchitectureRule.SuppressionComment, ArchitectureRule.SuppressionComment]);
	});
});

describe("analyzeModules", () => {
	it("reports one violation per offending construct with a file and a line", () => {
		const violations = analyzeModules({
			modules: [
				moduleOf("src/core/consumer.ts", "\n\nconst value = raw as string;\n"),
				moduleOf("src/core/other.ts", "const schema = z.unknown();\n"),
			],
		});

		expect(violations.map((violation) => [violation.filePath, violation.line, violation.rule])).toEqual([
			["src/core/consumer.ts", 3, ArchitectureRule.TypeAssertion],
			["src/core/other.ts", 1, ArchitectureRule.UnknownSchema],
		]);
	});

	it("orders violations by file path and then line", () => {
		const violations = analyzeModules({
			modules: [
				moduleOf("src/core/b.ts", "const one = a as string;\nconst two = b as string;\n"),
				moduleOf("src/core/a.ts", "const three = c as string;\n"),
			],
		});

		expect(violations.map((violation) => `${violation.filePath}:${String(violation.line)}`)).toEqual([
			"src/core/a.ts:1",
			"src/core/b.ts:1",
			"src/core/b.ts:2",
		]);
	});

	it("returns no violation for a conforming module", () => {
		const violations = analyzeModules({
			modules: [moduleOf("src/core/conforming.ts", "export const value = 1;\n")],
		});

		expect(violations).toEqual([]);
	});

	it("describes the violation message without external input", () => {
		const violations = analyzeModules({
			modules: [moduleOf("src/core/consumer.ts", "const value = raw as string;\n")],
		});

		expect(violations[0]?.message).toContain("assertions are prohibited");
	});
});

describe("analyzeSourceModule", () => {
	it("accepts a module that imports a non-relative specifier and a template-literal path", () => {
		const violations = analyzeSourceModule(
			moduleOf(
				"src/core/consumer.ts",
				'import { ok } from "neverthrow";\nexport const load = () => import(`./other.ts`);\nexport const target = ok;\n',
			),
			{ modules: [moduleOf("src/core/other.ts", "export const other = 1;\n")] },
		);

		expect(violations).toEqual([]);
	});

	it("ignores a dynamic import with no arguments", () => {
		const violations = analyzeSourceModule(moduleOf("src/core/consumer.ts", "const load = () => import();\n"), {
			modules: [],
		});

		expect(violations).toEqual([]);
	});

	it("ignores a dynamic import with a non-literal argument", () => {
		const violations = analyzeSourceModule(
			moduleOf("src/core/consumer.ts", "const load = (path: string) => import(path);\n"),
			{ modules: [] },
		);

		expect(violations).toEqual([]);
	});
});
