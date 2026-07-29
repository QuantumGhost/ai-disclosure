import { assertEquals } from "@std/assert";
import { z } from "zod";

const EXPECTED_PRODUCTION_MODULES = [
	"src/deploy/_cloudflare.ts",
	"src/deploy/_deno.ts",
	"src/deploy/_target.ts",
	"src/deploy/cloudflare_command.ts",
	"src/deploy/deno_command.ts",
	"src/evaluation/_codex.ts",
	"src/evaluation/_config.ts",
	"src/evaluation/_corpus.ts",
	"src/evaluation/_events.ts",
	"src/evaluation/_exposure.ts",
	"src/evaluation/_failure.ts",
	"src/evaluation/_json.ts",
	"src/evaluation/_preflight.ts",
	"src/evaluation/_report.ts",
	"src/evaluation/_runner.ts",
	"src/evaluation/model_context_tool_selection.ts",
	"src/hosted/_auth.ts",
	"src/hosted/_bindings.ts",
	"src/hosted/_config.ts",
	"src/hosted/_handler.ts",
	"src/hosted/_request.ts",
	"src/hosted/_runtime_config.ts",
	"src/hosted/_telemetry.ts",
	"src/hosted/cloudflare.ts",
	"src/hosted/config.ts",
	"src/hosted/deno.ts",
	"src/mcp/_request_metadata.ts",
	"src/mcp/_tool_response.ts",
	"src/mcp/protocol.ts",
	"src/mcp/server.ts",
	"src/model_context/model_context.ts",
	"src/process/_mode.ts",
	"src/process/_model_context.ts",
	"src/process/_serve.ts",
	"src/process/_stdio.ts",
	"src/process/main.ts",
	"src/result/result.ts",
	"src/smoke/_codex.ts",
	"src/smoke/_json.ts",
	"src/smoke/_plugin.ts",
	"src/smoke/codex.ts",
	"src/smoke/hosted.ts",
	"src/smoke/plugin.ts",
	"src/tooling/dependencies/_audit.ts",
	"src/tooling/dependencies/outdated.ts",
	"src/tooling/lint/plugin.ts",
] as const;

const PUBLIC_ENTRY_MODULES = new Set([
	"src/deploy/cloudflare_command.ts",
	"src/deploy/deno_command.ts",
	"src/evaluation/model_context_tool_selection.ts",
	"src/hosted/cloudflare.ts",
	"src/hosted/config.ts",
	"src/hosted/deno.ts",
	"src/mcp/server.ts",
	"src/mcp/protocol.ts",
	"src/model_context/model_context.ts",
	"src/process/main.ts",
	"src/result/result.ts",
	"src/smoke/codex.ts",
	"src/smoke/hosted.ts",
	"src/smoke/plugin.ts",
	"src/tooling/dependencies/outdated.ts",
	"src/tooling/lint/plugin.ts",
]);

const ALLOWED_PACKAGE_DEPENDENCIES = new Map<string, ReadonlySet<string>>([
	["result", new Set()],
	["model_context", new Set(["result"])],
	["mcp", new Set(["model_context", "result"])],
	["hosted", new Set(["mcp", "model_context", "result"])],
	["process", new Set(["hosted", "mcp", "model_context", "result"])],
	["deploy", new Set(["hosted", "mcp", "model_context", "process", "result"])],
	["evaluation", new Set(["mcp", "model_context", "result"])],
	["smoke", new Set(["hosted", "mcp", "model_context", "process", "result"])],
	["tooling/dependencies", new Set()],
	["tooling/lint", new Set(["result"])],
]);

const DenoInfoSchema = z.object({
	modules: z.array(
		z.object({
			specifier: z.string(),
			dependencies: z.array(
				z.object({
					code: z.object({ specifier: z.string() }).optional(),
					type: z.object({ specifier: z.string() }).optional(),
				}).passthrough(),
			).default([]),
		}).passthrough(),
	),
}).passthrough();

Deno.test("source packages expose the documented public graph and dependency direction", async () => {
	const productionModules = await listProductionModules();
	assertEquals(productionModules, [...EXPECTED_PRODUCTION_MODULES]);

	const graph = await loadDependencyGraph(productionModules);
	assertRootEntrypointDependencies(graph);
	assertPackageDependencies(graph);
	await assertPortablePackageSources(productionModules);
});

async function listProductionModules(): Promise<string[]> {
	const modules: string[] = [];
	await collectProductionModules("src", modules);
	return modules.sort();
}

async function collectProductionModules(directory: string, modules: string[]): Promise<void> {
	for await (const entry of Deno.readDir(directory)) {
		const entryPath = `${directory}/${entry.name}`;
		if (entry.isDirectory) {
			await collectProductionModules(entryPath, modules);
		} else if (entry.isFile && entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
			modules.push(entryPath);
		}
	}
}

async function loadDependencyGraph(entryModules: readonly string[]): Promise<Map<string, ReadonlySet<string>>> {
	const graph = new Map<string, Set<string>>();
	for (const entryModule of ["main.ts", "serverless.ts", ...entryModules]) {
		const output = await new Deno.Command(Deno.execPath(), {
			args: ["info", "--json", "--frozen", "--no-remote", entryModule],
			stdout: "piped",
			stderr: "piped",
		}).output();
		assertEquals(output.code, 0, new TextDecoder().decode(output.stderr));

		const info = DenoInfoSchema.parse(JSON.parse(new TextDecoder().decode(output.stdout)));
		for (const module of info.modules) {
			const sourceModule = repositoryModulePath(module.specifier);
			if (sourceModule === null) {
				continue;
			}
			const dependencies = graph.get(sourceModule) ?? new Set<string>();
			for (const dependency of module.dependencies) {
				for (const resolvedDependency of [dependency.code?.specifier, dependency.type?.specifier]) {
					if (resolvedDependency === undefined) {
						continue;
					}
					const dependencyModule = repositoryModulePath(resolvedDependency);
					if (dependencyModule !== null) {
						dependencies.add(dependencyModule);
					}
				}
			}
			graph.set(sourceModule, dependencies);
		}
	}
	return graph;
}

function repositoryModulePath(specifier: string): string | null {
	if (!specifier.startsWith("file:")) {
		return null;
	}
	const localPath = decodeURIComponent(new URL(specifier).pathname);
	const repositoryPrefix = `${Deno.cwd()}/`;
	return localPath.startsWith(repositoryPrefix) ? localPath.slice(repositoryPrefix.length) : null;
}

function assertRootEntrypointDependencies(graph: ReadonlyMap<string, ReadonlySet<string>>): void {
	assertEquals([...directRepositoryDependencies(graph, "main.ts")].sort(), ["src/process/main.ts"]);
	assertEquals([...directRepositoryDependencies(graph, "serverless.ts")].sort(), [
		"src/hosted/cloudflare.ts",
		"src/hosted/deno.ts",
	]);
	assertEquals(collectReachablePackages(graph, "serverless.ts").has("process"), false);
	assertEquals(collectReachablePackages(graph, "serverless.ts").has("evaluation"), false);
}

function assertPackageDependencies(graph: ReadonlyMap<string, ReadonlySet<string>>): void {
	for (const [sourceModule, dependencies] of graph) {
		const sourcePackage = sourcePackageName(sourceModule);
		if (sourcePackage === null) {
			continue;
		}
		const allowedDependencies = ALLOWED_PACKAGE_DEPENDENCIES.get(sourcePackage);
		if (allowedDependencies === undefined) {
			throw new Error(`Unexpected source package: ${sourcePackage}`);
		}

		for (const dependencyModule of dependencies) {
			const dependencyPackage = sourcePackageName(dependencyModule);
			if (dependencyPackage === null || dependencyPackage === sourcePackage) {
				continue;
			}
			assertEquals(
				allowedDependencies.has(dependencyPackage),
				true,
				`${sourceModule} must not depend on ${dependencyModule}.`,
			);
			assertEquals(
				PUBLIC_ENTRY_MODULES.has(dependencyModule),
				true,
				`${sourceModule} must import a public entry module instead of ${dependencyModule}.`,
			);
		}
	}
}

function directRepositoryDependencies(
	graph: ReadonlyMap<string, ReadonlySet<string>>,
	sourceModule: string,
): ReadonlySet<string> {
	const dependencies = graph.get(sourceModule);
	if (dependencies === undefined) {
		throw new Error(`Dependency graph is missing ${sourceModule}.`);
	}
	return dependencies;
}

function collectReachablePackages(
	graph: ReadonlyMap<string, ReadonlySet<string>>,
	entryModule: string,
): ReadonlySet<string> {
	const packages = new Set<string>();
	const visited = new Set<string>();
	const pending = [entryModule];
	while (pending.length > 0) {
		const sourceModule = pending.pop();
		if (sourceModule === undefined || visited.has(sourceModule)) {
			continue;
		}
		visited.add(sourceModule);
		const sourcePackage = sourcePackageName(sourceModule);
		if (sourcePackage !== null) {
			packages.add(sourcePackage);
		}
		for (const dependency of graph.get(sourceModule) ?? []) {
			pending.push(dependency);
		}
	}
	return packages;
}

function sourcePackageName(modulePath: string): string | null {
	const segments = modulePath.split("/");
	if (segments[0] !== "src" || segments.length < 3) {
		return null;
	}
	return segments[1] === "tooling" ? segments.slice(1, 3).join("/") : segments[1];
}

async function assertPortablePackageSources(productionModules: readonly string[]): Promise<void> {
	for (const modulePath of productionModules) {
		const sourcePackage = sourcePackageName(modulePath);
		if (sourcePackage !== "result" && sourcePackage !== "model_context" && sourcePackage !== "mcp") {
			continue;
		}
		const source = await Deno.readTextFile(modulePath);
		for (const forbiddenCapability of ["Deno.", "node:process", "server/stdio", "Deno.serve"]) {
			assertEquals(
				source.includes(forbiddenCapability),
				false,
				`${modulePath} contains runtime-specific capability ${forbiddenCapability}.`,
			);
		}
	}
}
