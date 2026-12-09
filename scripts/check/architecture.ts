import { readdir, readFile, stat } from "node:fs/promises";
import { posix } from "node:path";

import ts from "typescript";

import { isEntryModule, REPOSITORY_ROOT } from "../build.ts";

/**
 * The closed set of rules the architecture gate owns.
 *
 * Biome owns formatting, explicit `any`, non-null assertions, `@ts-ignore`, and import organization. Every rule that
 * needs the importing file's location, an enclosing expression, or a type relation is owned here and nowhere else.
 */
export enum ArchitectureRule {
	PrivateModuleBoundary = "private_module_boundary",
	DependencyDirection = "dependency_direction",
	CoreIoPurity = "core_io_purity",
	ObjectType = "object_type",
	TypeAssertion = "type_assertion",
	SuppressionComment = "suppression_comment",
	UnknownUsage = "unknown_usage",
	UnknownSchema = "z_unknown_schema",
	UnvalidatedJson = "unvalidated_json",
}

export interface ArchitectureViolation {
	readonly rule: ArchitectureRule;
	readonly filePath: string;
	readonly line: number;
	readonly message: string;
}

/**
 * One source module the gate inspects.
 */
export interface SourceModule {
	readonly filePath: string;
	readonly text: string;
}

/**
 * The in-memory module graph one gate run inspects.
 */
export interface ArchitectureContext {
	readonly modules: readonly SourceModule[];
	/** Paths that exist in the graph but are not analyzed, such as generated declaration files. */
	readonly additionalModulePaths?: readonly string[];
}

enum SourcePackage {
	Result = "result",
	Core = "core",
	Adapters = "adapters",
	Evaluation = "evaluation",
	Tooling = "tooling",
	Tests = "tests",
	Unknown = "unknown",
}

const ALLOWED_DEPENDENCIES: Readonly<Record<SourcePackage, readonly SourcePackage[]>> = {
	[SourcePackage.Result]: [SourcePackage.Result],
	[SourcePackage.Core]: [SourcePackage.Core, SourcePackage.Result],
	[SourcePackage.Adapters]: [SourcePackage.Adapters, SourcePackage.Core, SourcePackage.Result],
	[SourcePackage.Evaluation]: [
		SourcePackage.Evaluation,
		SourcePackage.Adapters,
		SourcePackage.Core,
		SourcePackage.Result,
	],
	[SourcePackage.Tooling]: [
		SourcePackage.Tooling,
		SourcePackage.Evaluation,
		SourcePackage.Adapters,
		SourcePackage.Core,
		SourcePackage.Result,
		SourcePackage.Tests,
	],
	[SourcePackage.Tests]: [
		SourcePackage.Tests,
		SourcePackage.Tooling,
		SourcePackage.Evaluation,
		SourcePackage.Adapters,
		SourcePackage.Core,
		SourcePackage.Result,
	],
	[SourcePackage.Unknown]: [
		SourcePackage.Tests,
		SourcePackage.Tooling,
		SourcePackage.Evaluation,
		SourcePackage.Adapters,
		SourcePackage.Core,
		SourcePackage.Result,
		SourcePackage.Unknown,
	],
};

const PURE_PACKAGES: readonly SourcePackage[] = [SourcePackage.Result, SourcePackage.Core];

const TEST_ROOT_PREFIX = "tests/";

const PRIVATE_MODULE_PREFIX = "_";

const NODE_BUILTIN_PREFIX = "node:";

const SCHEMA_SUFFIX = "Schema";

const HELPER_SCHEMA_IDENTIFIER = "schema";

const SCHEMA_PARSE_METHODS: ReadonlySet<string> = new Set(["parse", "safeParse", "parseAsync", "safeParseAsync"]);

// These tokens are assembled from fragments so the gate's own source never contains a scannable directive.
const BIOME_SUPPRESSION_TOKEN = `${["biome", "ignore"].join("-")}`;
const TYPESCRIPT_SUPPRESSION_TOKEN = `${["@ts", "expect-error"].join("-")}`;

const SUPPRESSION_TOKENS: readonly string[] = [BIOME_SUPPRESSION_TOKEN, TYPESCRIPT_SUPPRESSION_TOKEN];

const TOOLING_ROOT_FILES: ReadonlySet<string> = new Set<string>([
	"vitest.config.ts",
	"vitest.unit.config.ts",
	"vitest.integration.config.ts",
]);

function packageOf(filePath: string): SourcePackage {
	if (TOOLING_ROOT_FILES.has(filePath)) {
		return SourcePackage.Tooling;
	}
	if (filePath.startsWith("src/result/")) {
		return SourcePackage.Result;
	}
	if (filePath.startsWith("src/core/")) {
		return SourcePackage.Core;
	}
	if (filePath.startsWith("src/adapters/")) {
		return SourcePackage.Adapters;
	}
	if (filePath.startsWith("src/eval/")) {
		return SourcePackage.Evaluation;
	}
	if (filePath.startsWith("scripts/")) {
		return SourcePackage.Tooling;
	}
	if (filePath.startsWith(TEST_ROOT_PREFIX)) {
		return SourcePackage.Tests;
	}
	return SourcePackage.Unknown;
}

function forEachNode(root: ts.Node, visit: (node: ts.Node) => void): void {
	visit(root);
	ts.forEachChild(root, (child) => forEachNode(child, visit));
}

function moduleSpecifierText(node: ts.Node): string | null {
	if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
		return node.text;
	}
	return null;
}

type ImportReferenceKind = "import" | "import-type" | "export" | "dynamic";

interface ImportReference {
	readonly kind: ImportReferenceKind;
	readonly specifier: string;
	readonly node: ts.Node;
}

function collectImportReferences(sourceFile: ts.SourceFile): readonly ImportReference[] {
	const references: ImportReference[] = [];
	forEachNode(sourceFile, (node) => {
		if (ts.isImportDeclaration(node)) {
			const specifier = moduleSpecifierText(node.moduleSpecifier);
			if (specifier !== null) {
				references.push({ kind: "import", specifier, node });
			}
			return;
		}
		if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined) {
			const specifier = moduleSpecifierText(node.moduleSpecifier);
			if (specifier !== null) {
				references.push({ kind: "export", specifier, node });
			}
			return;
		}
		if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
			const firstArgument = node.arguments[0];
			if (firstArgument === undefined) {
				return;
			}
			const specifier = moduleSpecifierText(firstArgument);
			if (specifier !== null) {
				references.push({ kind: "dynamic", specifier, node });
			}
			return;
		}
		if (ts.isImportTypeNode(node)) {
			const argument = ts.isLiteralTypeNode(node.argument) ? node.argument.literal : node.argument;
			const specifier = moduleSpecifierText(argument);
			if (specifier !== null) {
				references.push({ kind: "import-type", specifier, node });
			}
		}
	});
	return references;
}

function isRelativeSpecifier(specifier: string): boolean {
	return specifier.startsWith("./") || specifier.startsWith("../");
}

function resolveLocalModule(fromFilePath: string, specifier: string, known: (path: string) => boolean): string | null {
	if (!isRelativeSpecifier(specifier)) {
		return null;
	}
	const base = posix.normalize(posix.join(posix.dirname(fromFilePath), specifier));
	const escapesRoot = base === ".." || base.startsWith("../");
	if (escapesRoot) {
		return null;
	}
	for (const candidate of [base, `${base}.ts`, `${base}/index.ts`]) {
		if (known(candidate)) {
			return candidate;
		}
	}
	return null;
}

function isConstTypeReference(node: ts.TypeNode): boolean {
	if (!ts.isTypeReferenceNode(node)) {
		return false;
	}
	const typeName = node.typeName;
	return ts.isIdentifier(typeName) && typeName.text === "const";
}

function isSchemaParseCall(node: ts.CallExpression): boolean {
	const callee = node.expression;
	if (!ts.isPropertyAccessExpression(callee)) {
		return false;
	}
	if (!SCHEMA_PARSE_METHODS.has(callee.name.text)) {
		return false;
	}
	const target = callee.expression;
	if (!ts.isIdentifier(target)) {
		return false;
	}
	return isSchemaIdentifier(target.text);
}

/**
 * Reports whether an identifier names a boundary schema.
 *
 * A schema binding is either a named `…Schema` constant or the `schema` parameter of a typed helper such as
 * `parseJsonLine(text, schema)`, which validates the decoded value through that schema.
 */
function isSchemaIdentifier(name: string): boolean {
	return name.endsWith(SCHEMA_SUFFIX) || name === HELPER_SCHEMA_IDENTIFIER;
}

function isJsonParseCall(node: ts.CallExpression): boolean {
	const callee = node.expression;
	if (!ts.isPropertyAccessExpression(callee)) {
		return false;
	}
	if (!ts.isIdentifier(callee.expression)) {
		return false;
	}
	return callee.expression.text === "JSON" && callee.name.text === "parse";
}

function isUnknownSchemaCall(node: ts.CallExpression): boolean {
	const callee = node.expression;
	if (!ts.isPropertyAccessExpression(callee)) {
		return false;
	}
	if (!ts.isIdentifier(callee.expression)) {
		return false;
	}
	return callee.expression.text === "z" && callee.name.text === "unknown";
}

function unwrapParentheses(node: ts.Node): ts.Node {
	let current = node;
	while (ts.isParenthesizedExpression(current)) {
		current = current.expression;
	}
	return current;
}

function isFunctionLikeNode(node: ts.Node): boolean {
	return (
		ts.isFunctionDeclaration(node) ||
		ts.isFunctionExpression(node) ||
		ts.isArrowFunction(node) ||
		ts.isMethodDeclaration(node) ||
		ts.isConstructorDeclaration(node) ||
		ts.isGetAccessorDeclaration(node) ||
		ts.isSetAccessorDeclaration(node)
	);
}

function enclosingFunction(node: ts.Node): ts.Node | null {
	let current: ts.Node | undefined = node.parent;
	while (current !== undefined) {
		if (isFunctionLikeNode(current)) {
			return current;
		}
		current = current.parent;
	}
	return null;
}

function functionBody(declaration: ts.Node): ts.Node | null {
	if (
		ts.isFunctionDeclaration(declaration) ||
		ts.isFunctionExpression(declaration) ||
		ts.isArrowFunction(declaration) ||
		ts.isMethodDeclaration(declaration) ||
		ts.isConstructorDeclaration(declaration) ||
		ts.isGetAccessorDeclaration(declaration) ||
		ts.isSetAccessorDeclaration(declaration)
	) {
		const body = declaration.body;
		return body === undefined ? null : body;
	}
	return null;
}

function bodyValidatesParameter(body: ts.Node, parameterName: string): boolean {
	let validated = false;
	forEachNode(body, (node) => {
		if (validated || !ts.isCallExpression(node) || !isSchemaParseCall(node)) {
			return;
		}
		const firstArgument = node.arguments[0];
		if (firstArgument !== undefined && ts.isIdentifier(firstArgument) && firstArgument.text === parameterName) {
			validated = true;
		}
	});
	return validated;
}

interface ModuleAnalyzer {
	readonly sourceFile: ts.SourceFile;
	readonly violations: ArchitectureViolation[];
	report(rule: ArchitectureRule, node: ts.Node, message: string): void;
}

function createAnalyzer(module: SourceModule): ModuleAnalyzer {
	const sourceFile = ts.createSourceFile(module.filePath, module.text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const violations: ArchitectureViolation[] = [];
	return {
		sourceFile,
		violations,
		report(rule, node, message) {
			const position = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
			violations.push({ rule, filePath: module.filePath, line: position.line + 1, message });
		},
	};
}

function checkPrivateBoundary(
	analyzer: ModuleAnalyzer,
	module: SourceModule,
	references: readonly ImportReference[],
	known: (path: string) => boolean,
): void {
	const importerIsIntegrationTest = module.filePath.startsWith(TEST_ROOT_PREFIX);
	for (const reference of references) {
		const resolved = resolveLocalModule(module.filePath, reference.specifier, known);
		if (resolved === null) {
			continue;
		}
		if (!posix.basename(resolved).startsWith(PRIVATE_MODULE_PREFIX)) {
			continue;
		}
		if (importerIsIntegrationTest) {
			continue;
		}
		const owner = posix.dirname(resolved);
		const importerInsideOwner = module.filePath.startsWith(`${owner}/`);
		if (!importerInsideOwner) {
			analyzer.report(
				ArchitectureRule.PrivateModuleBoundary,
				reference.node,
				`${reference.kind} of package-private module ${resolved} from outside ${owner}/`,
			);
		}
	}
}

function checkDependencyDirection(
	analyzer: ModuleAnalyzer,
	module: SourceModule,
	references: readonly ImportReference[],
	known: (path: string) => boolean,
): void {
	const importerPackage = packageOf(module.filePath);
	const allowed = ALLOWED_DEPENDENCIES[importerPackage];
	for (const reference of references) {
		if (reference.specifier.startsWith(NODE_BUILTIN_PREFIX)) {
			if (PURE_PACKAGES.includes(importerPackage)) {
				analyzer.report(
					ArchitectureRule.CoreIoPurity,
					reference.node,
					`pure package imports the Node.js built-in ${reference.specifier}`,
				);
			}
			continue;
		}
		const resolved = resolveLocalModule(module.filePath, reference.specifier, known);
		if (resolved === null) {
			continue;
		}
		const targetPackage = packageOf(resolved);
		if (!allowed.includes(targetPackage)) {
			analyzer.report(
				ArchitectureRule.DependencyDirection,
				reference.node,
				`${importerPackage} must not depend on ${targetPackage} (${resolved})`,
			);
		}
	}
}

function isNonValueIdentifierPosition(node: ts.Node, parent: ts.Node): boolean {
	if (ts.isPropertyAccessExpression(parent)) {
		return parent.name === node;
	}
	if (ts.isPropertyAssignment(parent)) {
		return parent.name === node;
	}
	if (ts.isPropertyDeclaration(parent)) {
		return parent.name === node;
	}
	if (ts.isPropertySignature(parent)) {
		return parent.name === node;
	}
	if (ts.isMethodDeclaration(parent)) {
		return parent.name === node;
	}
	return false;
}

function checkPurePackageIdentifiers(analyzer: ModuleAnalyzer): void {
	if (!PURE_PACKAGES.includes(packageOf(analyzer.sourceFile.fileName))) {
		return;
	}
	forEachNode(analyzer.sourceFile, (node) => {
		if (!ts.isIdentifier(node) || node.text !== "process") {
			return;
		}
		if (isNonValueIdentifierPosition(node, node.parent)) {
			return;
		}
		analyzer.report(
			ArchitectureRule.CoreIoPurity,
			node,
			"pure package must not read process state; the adapter tree owns that capability",
		);
	});
}

function checkTypeConstructs(analyzer: ModuleAnalyzer): void {
	forEachNode(analyzer.sourceFile, (node) => {
		if (node.kind === ts.SyntaxKind.ObjectKeyword) {
			analyzer.report(
				ArchitectureRule.ObjectType,
				node,
				"the lowercase object type is prohibited; use a concrete shape, z.object(...), or a typeof guard",
			);
			return;
		}
		if (ts.isAsExpression(node)) {
			if (!isConstTypeReference(node.type)) {
				analyzer.report(
					ArchitectureRule.TypeAssertion,
					node,
					"as assertions are prohibited; validate, narrow, or construct the value instead",
				);
			}
			return;
		}
		if (ts.isTypeAssertionExpression(node)) {
			analyzer.report(
				ArchitectureRule.TypeAssertion,
				node,
				"angle-bracket assertions are prohibited; validate, narrow, or construct the value instead",
			);
			return;
		}
		if (ts.isCallExpression(node) && isUnknownSchemaCall(node)) {
			analyzer.report(
				ArchitectureRule.UnknownSchema,
				node,
				"z.unknown() is prohibited; define a concrete boundary schema instead",
			);
			return;
		}
		if (ts.isCallExpression(node) && isJsonParseCall(node) && !isValidatedJsonParse(node)) {
			analyzer.report(
				ArchitectureRule.UnvalidatedJson,
				node,
				"JSON.parse() must be consumed immediately by a named …Schema parse or safeParse call",
			);
		}
	});
}

function isValidatedJsonParse(node: ts.CallExpression): boolean {
	let current: ts.Node = node;
	let parent: ts.Node | undefined = current.parent;
	while (parent !== undefined && ts.isParenthesizedExpression(parent)) {
		current = parent;
		parent = parent.parent;
	}
	if (parent === undefined || !ts.isCallExpression(parent) || !isSchemaParseCall(parent)) {
		return false;
	}
	for (const argument of parent.arguments) {
		if (unwrapParentheses(argument) === node) {
			return true;
		}
	}
	return false;
}

function checkUnknownUsage(analyzer: ModuleAnalyzer): void {
	forEachNode(analyzer.sourceFile, (node) => {
		if (node.kind !== ts.SyntaxKind.UnknownKeyword) {
			return;
		}
		const parameter = node.parent;
		if (!ts.isParameter(parameter) || parameter.type !== node) {
			analyzer.report(
				ArchitectureRule.UnknownUsage,
				node,
				"unknown is permitted only as a parameter whose first semantic use is a …Schema parse or safeParse call",
			);
			return;
		}
		const declaration = enclosingFunction(parameter);
		if (declaration === null) {
			analyzer.report(ArchitectureRule.UnknownUsage, parameter, "unknown parameter has no enclosing function");
			return;
		}
		const body = functionBody(declaration);
		if (body === null || !ts.isIdentifier(parameter.name) || !bodyValidatesParameter(body, parameter.name.text)) {
			analyzer.report(
				ArchitectureRule.UnknownUsage,
				parameter,
				"unknown parameter must be validated immediately by a named …Schema parse or safeParse call",
			);
		}
	});
}

function checkSuppressionComments(analyzer: ModuleAnalyzer, text: string): void {
	const lines = text.split("\n");
	for (const [index, line] of lines.entries()) {
		for (const token of SUPPRESSION_TOKENS) {
			if (line.includes(token)) {
				analyzer.violations.push({
					rule: ArchitectureRule.SuppressionComment,
					filePath: analyzer.sourceFile.fileName,
					line: index + 1,
					message: `suppression directive "${token}" is not accepted`,
				});
			}
		}
	}
}

/**
 * Analyzes one module against every gate rule.
 */
export function analyzeSourceModule(
	module: SourceModule,
	context: ArchitectureContext,
): readonly ArchitectureViolation[] {
	const knownPaths = new Set<string>(context.additionalModulePaths ?? []);
	for (const candidate of context.modules) {
		knownPaths.add(candidate.filePath);
	}
	const known = (path: string): boolean => knownPaths.has(path);

	const analyzer = createAnalyzer(module);
	const references = collectImportReferences(analyzer.sourceFile);

	checkPrivateBoundary(analyzer, module, references, known);
	checkDependencyDirection(analyzer, module, references, known);
	checkPurePackageIdentifiers(analyzer);
	checkTypeConstructs(analyzer);
	checkUnknownUsage(analyzer);
	checkSuppressionComments(analyzer, module.text);

	return analyzer.violations;
}

/**
 * Analyzes every module in one graph and returns all violations in a stable order.
 */
export function analyzeModules(context: ArchitectureContext): readonly ArchitectureViolation[] {
	const violations: ArchitectureViolation[] = [];
	for (const module of context.modules) {
		violations.push(...analyzeSourceModule(module, context));
	}
	return violations.sort((left, right) => {
		if (left.filePath !== right.filePath) {
			return left.filePath.localeCompare(right.filePath);
		}
		return left.line - right.line;
	});
}

const SCANNED_DIRECTORIES: readonly string[] = ["src", "scripts", "tests"];

const SCANNED_ROOT_FILES: readonly string[] = [...TOOLING_ROOT_FILES];

const SKIPPED_DIRECTORY_NAMES: ReadonlySet<string> = new Set([
	"node_modules",
	"coverage",
	"temp",
	"tmp",
	"plugins",
	"dist",
	".git",
]);

const TYPESCRIPT_EXTENSION = ".ts";

const DECLARATION_EXTENSION = ".d.ts";

async function collectModulePaths(root: string, relativePath: string): Promise<readonly string[]> {
	const paths: string[] = [];
	const entries = await readdir(posix.join(root, relativePath), { withFileTypes: true });
	for (const entry of entries) {
		const childPath = posix.join(relativePath, entry.name);
		if (entry.isDirectory()) {
			if (SKIPPED_DIRECTORY_NAMES.has(entry.name)) {
				continue;
			}
			paths.push(...(await collectModulePaths(root, childPath)));
			continue;
		}
		if (entry.name.endsWith(TYPESCRIPT_EXTENSION) && !entry.name.endsWith(DECLARATION_EXTENSION)) {
			paths.push(childPath);
		}
	}
	return paths;
}

/**
 * Reads every committed module the gate inspects.
 */
export async function readRepositoryModules(root: string): Promise<readonly SourceModule[]> {
	const modulePaths = new Set<string>();
	for (const directory of SCANNED_DIRECTORIES) {
		if (!(await pathExists(posix.join(root, directory)))) {
			continue;
		}
		for (const path of await collectModulePaths(root, directory)) {
			modulePaths.add(path);
		}
	}
	for (const file of SCANNED_ROOT_FILES) {
		if (await pathExists(posix.join(root, file))) {
			modulePaths.add(file);
		}
	}

	const modules: SourceModule[] = [];
	for (const modulePath of [...modulePaths].sort()) {
		modules.push({ filePath: modulePath, text: await readFile(posix.join(root, modulePath), "utf8") });
	}
	return modules;
}

async function pathExists(path: string): Promise<boolean> {
	try {
		await stat(path);
		return true;
	} catch {
		return false;
	}
}

async function run(): Promise<void> {
	const modules = await readRepositoryModules(REPOSITORY_ROOT);
	const violations = analyzeModules({ modules });
	if (violations.length === 0) {
		process.stdout.write(`architecture: ${String(modules.length)} modules satisfy the gate\n`);
		return;
	}
	for (const violation of violations) {
		process.stderr.write(`${violation.filePath}:${String(violation.line)}: ${violation.rule}: ${violation.message}\n`);
	}
	process.exitCode = 1;
}

if (isEntryModule(import.meta.url)) {
	await run();
}
