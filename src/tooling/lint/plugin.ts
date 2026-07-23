import {
	basename,
	dirname,
	fromFileUrl,
	isAbsolute,
	join,
	relative,
	resolve,
	SEPARATOR,
	toFileUrl,
} from "@std/path";

const SCHEMA_METHODS = new Set(["parse", "safeParse"]);
const REPOSITORY_ROOT = fromFileUrl(new URL("../../../", import.meta.url));
const INTEGRATION_TESTS_DIRECTORY = join(REPOSITORY_ROOT, "tests");
const TYPE_SAFETY_RULES = new Set([
	"ban-types",
	"no-explicit-any",
	"no-non-null-assertion",
	"ai-disclosure/no-object-type",
	"ai-disclosure/no-unsafe-type-assertion",
	"ai-disclosure/no-unvalidated-unknown",
	"ai-disclosure/require-validated-json",
	"ai-disclosure/no-type-safety-ignore",
]);

enum PrivateModuleReferenceKind {
	Import = "import",
	ReExport = "re-export",
}

const noObjectTypeRule: Deno.lint.Rule = {
	create(context) {
		return {
			TSObjectKeyword(node) {
				context.report({
					node,
					message: "The TypeScript object type is not allowed.",
					hint: "Use a concrete interface, a discriminated union, or runtime object validation.",
				});
			},
		};
	},
};

const noCrossPackagePrivateImportRule: Deno.lint.Rule = {
	create(context) {
		const importerPath = resolve(context.filename);
		if (isWithinDirectory(INTEGRATION_TESTS_DIRECTORY, importerPath)) {
			return {};
		}
		const importerUrl = toFileUrl(importerPath);

		return {
			ImportDeclaration(node) {
				reportPrivateModuleReference(
					context,
					importerPath,
					importerUrl,
					node.source,
					PrivateModuleReferenceKind.Import,
				);
			},
			ExportNamedDeclaration(node) {
				if (node.source !== null) {
					reportPrivateModuleReference(
						context,
						importerPath,
						importerUrl,
						node.source,
						PrivateModuleReferenceKind.ReExport,
					);
				}
			},
			ExportAllDeclaration(node) {
				reportPrivateModuleReference(
					context,
					importerPath,
					importerUrl,
					node.source,
					PrivateModuleReferenceKind.ReExport,
				);
			},
			TSImportType(node) {
				if (
					node.argument.type === "TSLiteralType" &&
					node.argument.literal.type === "Literal" &&
					typeof node.argument.literal.value === "string"
				) {
					reportPrivateModuleReference(
						context,
						importerPath,
						importerUrl,
						node.argument.literal,
						PrivateModuleReferenceKind.Import,
					);
				}
			},
			ImportExpression(node) {
				if (node.source.type === "Literal" && typeof node.source.value === "string") {
					reportPrivateModuleReference(
						context,
						importerPath,
						importerUrl,
						node.source,
						PrivateModuleReferenceKind.Import,
					);
				}
			},
		};
	},
};

const noUnsafeTypeAssertionRule: Deno.lint.Rule = {
	create(context) {
		return {
			TSAsExpression(node) {
				if (isConstAssertion(node)) {
					return;
				}
				context.report({
					node,
					message: "Type assertions are not allowed to override inferred types.",
					hint:
						"Validate external data, narrow the value, use satisfies, or construct the target type explicitly.",
				});
			},
			TSTypeAssertion(node) {
				context.report({
					node,
					message: "Angle-bracket type assertions are not allowed.",
					hint: "Validate external data, narrow the value, or construct the target type explicitly.",
				});
			},
		};
	},
};

type UnknownBinding = {
	node: Deno.lint.TSUnknownKeyword;
	identifier: Deno.lint.Identifier;
	scopeRange: Deno.lint.Range;
};

const noUnvalidatedUnknownRule: Deno.lint.Rule = {
	create(context) {
		const identifiers: Deno.lint.Identifier[] = [];
		const externalBindings: UnknownBinding[] = [];

		return {
			Identifier(node) {
				identifiers.push(node);
			},
			TSUnknownKeyword(node) {
				const binding = readExternalUnknownBinding(context, node);
				if (binding === null) {
					reportUnvalidatedUnknown(context, node);
					return;
				}
				externalBindings.push(binding);
			},
			CallExpression(node) {
				if (isZodUnknownCall(node)) {
					context.report({
						node,
						message: "z.unknown() does not produce a concrete internal structure.",
						hint: "Define a specific schema and project unrelated external fields away at the boundary.",
					});
				}
			},
			"Program:exit"() {
				for (const binding of externalBindings) {
					const firstReference = identifiers.find((identifier) =>
						identifier.name === binding.identifier.name &&
						identifier.range[0] > binding.identifier.range[1] &&
						identifier.range[0] >= binding.scopeRange[0] &&
						identifier.range[1] <= binding.scopeRange[1]
					);
					if (firstReference === undefined || !isDirectSchemaArgument(context, firstReference)) {
						reportUnvalidatedUnknown(context, binding.node);
					}
				}
			},
		};
	},
};

const requireValidatedJsonRule: Deno.lint.Rule = {
	create(context) {
		return {
			CallExpression(node) {
				if (!isJsonDecoderCall(node) || isDirectSchemaArgument(context, node)) {
					return;
				}
				context.report({
					node,
					message: "Decoded JSON must be consumed directly by a specific schema.",
					hint: "Use ResponseSchema.parse(await response.json()) or InputSchema.safeParse(JSON.parse(text)).",
				});
			},
		};
	},
};

const noTypeSafetyIgnoreRule: Deno.lint.Rule = {
	create(context) {
		return {
			Program() {
				for (const comment of context.sourceCode.getAllComments()) {
					if (!isTypeSafetyIgnore(comment.value)) {
						continue;
					}
					context.report({
						range: comment.range,
						message: "Type-safety diagnostics cannot be suppressed locally.",
						hint: "Fix the type boundary instead of adding a Deno or TypeScript ignore comment.",
					});
				}
			},
		};
	},
};

function isConstAssertion(node: Deno.lint.TSAsExpression): boolean {
	return node.typeAnnotation.type === "TSTypeReference" &&
		node.typeAnnotation.typeName.type === "Identifier" &&
		node.typeAnnotation.typeName.name === "const";
}

function reportPrivateModuleReference(
	context: Deno.lint.RuleContext,
	importerPath: string,
	importerUrl: URL,
	source: Deno.lint.StringLiteral,
	referenceKind: PrivateModuleReferenceKind,
): void {
	if (!isRelativeModuleSpecifier(source.value)) {
		return;
	}

	const privateTarget = resolve(fromFileUrl(new URL(source.value, importerUrl)));
	if (!basename(privateTarget).startsWith("_")) {
		return;
	}

	const owningDirectory = dirname(privateTarget);
	if (!isWithinDirectory(owningDirectory, importerPath)) {
		reportCrossPackagePrivateImport(context, source, privateTarget, owningDirectory);
		return;
	}
	if (referenceKind === PrivateModuleReferenceKind.Import || basename(importerPath).startsWith("_")) {
		return;
	}

	context.report({
		node: source,
		message: `Private module "${privateTarget}" cannot be re-exported by public module "${importerPath}".`,
		hint:
			"Keep the re-export in an underscore-prefixed private module or expose an intentional public declaration.",
	});
}

function reportCrossPackagePrivateImport(
	context: Deno.lint.RuleContext,
	source: Deno.lint.StringLiteral,
	privateTarget: string,
	owningDirectory: string,
): void {
	context.report({
		node: source,
		message: `Private module "${privateTarget}" belongs to "${owningDirectory}".`,
		hint: `Import the owning package's public interface or move package-local code beneath "${owningDirectory}".`,
	});
}

function isRelativeModuleSpecifier(source: string): boolean {
	return source.startsWith("./") || source.startsWith("../");
}

function isWithinDirectory(directoryPath: string, filePath: string): boolean {
	const relativePath = relative(directoryPath, filePath);
	return relativePath !== ".." && !relativePath.startsWith(`..${SEPARATOR}`) && !isAbsolute(relativePath);
}

function readExternalUnknownBinding(
	context: Deno.lint.RuleContext,
	node: Deno.lint.TSUnknownKeyword,
): UnknownBinding | null {
	const ancestors = context.sourceCode.getAncestors(node);
	const typeAnnotation = ancestors.at(-1);
	const identifier = ancestors.at(-2);
	const declaration = ancestors.at(-3);
	if (
		typeAnnotation?.type !== "TSTypeAnnotation" || identifier?.type !== "Identifier" ||
		(declaration?.type !== "VariableDeclarator" &&
			declaration?.type !== "FunctionDeclaration" &&
			declaration?.type !== "FunctionExpression" &&
			declaration?.type !== "ArrowFunctionExpression")
	) {
		return null;
	}

	const scope = ancestors.findLast((ancestor) =>
		ancestor.type === "FunctionDeclaration" ||
		ancestor.type === "FunctionExpression" ||
		ancestor.type === "ArrowFunctionExpression"
	) ?? context.sourceCode.ast;
	return {
		node,
		identifier,
		scopeRange: scope.range,
	};
}

function reportUnvalidatedUnknown(context: Deno.lint.RuleContext, node: Deno.lint.TSUnknownKeyword): void {
	context.report({
		node,
		message: "unknown is allowed only for an external input that is immediately schema-validated.",
		hint: "Parse the boundary value with a concrete *Schema.parse or *Schema.safeParse call before propagation.",
	});
}

function isZodUnknownCall(node: Deno.lint.CallExpression): boolean {
	return isMemberCall(node, "z", "unknown");
}

function isJsonDecoderCall(node: Deno.lint.CallExpression): boolean {
	if (isMemberCall(node, "JSON", "parse")) {
		return true;
	}
	return node.arguments.length === 0 &&
		node.callee.type === "MemberExpression" &&
		!node.callee.computed &&
		node.callee.property.type === "Identifier" &&
		node.callee.property.name === "json";
}

function isMemberCall(node: Deno.lint.CallExpression, objectName: string, propertyName: string): boolean {
	return node.callee.type === "MemberExpression" &&
		!node.callee.computed &&
		node.callee.object.type === "Identifier" &&
		node.callee.object.name === objectName &&
		node.callee.property.type === "Identifier" &&
		node.callee.property.name === propertyName;
}

function isDirectSchemaArgument(context: Deno.lint.RuleContext, node: Deno.lint.Node): boolean {
	const ancestors = context.sourceCode.getAncestors(node);
	let argumentNode = node;
	let parent = ancestors.at(-1);
	if (parent?.type === "AwaitExpression") {
		argumentNode = parent;
		parent = ancestors.at(-2);
	}
	if (parent?.type !== "CallExpression" || !isSpecificSchemaParse(parent)) {
		return false;
	}
	return parent.arguments.some((argument) => rangesEqual(argument.range, argumentNode.range));
}

function isSpecificSchemaParse(node: Deno.lint.CallExpression): boolean {
	if (
		node.callee.type !== "MemberExpression" || node.callee.computed ||
		node.callee.object.type !== "Identifier" ||
		!node.callee.object.name.endsWith("Schema") ||
		node.callee.property.type !== "Identifier"
	) {
		return false;
	}
	return SCHEMA_METHODS.has(node.callee.property.name);
}

function rangesEqual(left: Deno.lint.Range, right: Deno.lint.Range): boolean {
	return left[0] === right[0] && left[1] === right[1];
}

function isTypeSafetyIgnore(comment: string): boolean {
	if (/\@ts-(?:ignore|expect-error|nocheck)\b/.test(comment)) {
		return true;
	}
	const match = comment.match(/\bdeno-lint-ignore(?:-file)?\b(?<rules>.*)$/);
	if (match === null) {
		return false;
	}
	const rules = match.groups?.rules.trim().split(/\s+/).filter(Boolean) ?? [];
	return rules.length === 0 || rules.some((rule) => TYPE_SAFETY_RULES.has(rule));
}

const plugin = {
	name: "ai-disclosure",
	rules: {
		"no-object-type": noObjectTypeRule,
		"no-cross-package-private-import": noCrossPackagePrivateImportRule,
		"no-unsafe-type-assertion": noUnsafeTypeAssertionRule,
		"no-unvalidated-unknown": noUnvalidatedUnknownRule,
		"require-validated-json": requireValidatedJsonRule,
		"no-type-safety-ignore": noTypeSafetyIgnoreRule,
	},
} satisfies Deno.lint.Plugin;

export default plugin;
