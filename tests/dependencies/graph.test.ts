import { assertEquals, assertThrows } from "@std/assert";
import { z } from "zod";

enum PackageRegistry {
	Jsr = "jsr",
	Npm = "npm",
}

interface DirectImportIdentity {
	readonly registry: PackageRegistry;
	readonly packageName: string;
	readonly subpath: string;
}

type PackageKey = `${PackageRegistry}:${string}`;

const EXPECTED_DIRECT_IMPORTS: ReadonlyMap<string, DirectImportIdentity> = new Map([
	["@modelcontextprotocol/client", npmPackage("@modelcontextprotocol/client")],
	["@modelcontextprotocol/client/stdio", npmPackage("@modelcontextprotocol/client", "/stdio")],
	["@modelcontextprotocol/server", npmPackage("@modelcontextprotocol/server")],
	["@modelcontextprotocol/server/stdio", npmPackage("@modelcontextprotocol/server", "/stdio")],
	["@std/assert", jsrPackage("@std/assert")],
	["@std/assert/", jsrPackage("@std/assert", "/")],
	["@std/path", jsrPackage("@std/path")],
	["jose", npmPackage("jose")],
	["neverthrow", npmPackage("neverthrow")],
	["zod", npmPackage("zod")],
]);

const DOCUMENTED_PRERELEASE_PACKAGES: ReadonlyMap<PackageKey, string> = new Map([
	[packageKey(PackageRegistry.Npm, "unenv"), "Wrangler runtime emulation dependency"],
	[packageKey(PackageRegistry.Npm, "youch"), "Wrangler Miniflare error-rendering dependency"],
]);

const SOURCE_AND_TEST_ROOTS = ["src", "tests"] as const;
const ROOT_ENTRYPOINTS = ["main.ts", "serverless.ts"] as const;

const StableVersionSchema = z.string().regex(/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/);
const ResolvedVersionSchema = z.string()
	.regex(
		/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/,
	)
	.transform((version) => {
		const buildStart = version.indexOf("+");
		const coreAndPrerelease = buildStart === -1 ? version : version.slice(0, buildStart);
		const prereleaseStart = coreAndPrerelease.indexOf("-");
		return {
			major: Number(version.slice(0, version.indexOf("."))),
			prerelease: prereleaseStart === -1 ? null : coreAndPrerelease.slice(prereleaseStart + 1),
			version,
		};
	});
const CompatibleSpecifierCapturesSchema = z.tuple([
	z.nativeEnum(PackageRegistry),
	z.string().min(1),
	StableVersionSchema,
	z.string().optional(),
]);
const DenoConfigSchema = z.object({
	imports: z.record(z.string(), z.string()),
	tasks: z.object({ wrangler: z.string() }).passthrough(),
});
const DenoInfoSchema = z.object({
	modules: z.array(z.object({ specifier: z.string() }).passthrough()),
	npmPackages: z.record(
		z.string(),
		z.object({
			name: z.string(),
			version: ResolvedVersionSchema,
		}).passthrough(),
	),
}).passthrough();
const DenoLockSchema = z.object({
	version: z.literal("5"),
	jsr: z.record(
		z.string(),
		z.object({
			integrity: z.string(),
			dependencies: z.array(z.string()).optional(),
		}).passthrough(),
	),
}).passthrough();
const ResolvedJsrPackageCapturesSchema = z.tuple([z.string().min(1), ResolvedVersionSchema]);

Deno.test("direct dependency intent is centralized in deno.jsonc", async () => {
	const config = DenoConfigSchema.parse(JSON.parse(await Deno.readTextFile("deno.jsonc")));
	assertEquals(new Set(Object.keys(config.imports)), new Set(EXPECTED_DIRECT_IMPORTS.keys()));

	const declarationsByAlias = new Map<string, ReturnType<typeof parseCompatiblePackageSpecifier>>();
	const rangesByPackage = new Map<string, string>();
	for (const [alias, specifier] of Object.entries(config.imports)) {
		const expectedIdentity = EXPECTED_DIRECT_IMPORTS.get(alias);
		if (expectedIdentity === undefined) {
			throw new Error(`Unexpected direct dependency alias: ${alias}`);
		}

		const declaration = parseCompatiblePackageSpecifier(specifier);
		assertEquals(packageIdentity(declaration), expectedIdentity, alias);
		declarationsByAlias.set(alias, declaration);

		const packageKey = `${declaration.registry}:${declaration.packageName}`;
		const existingRange = rangesByPackage.get(packageKey);
		if (existingRange !== undefined) {
			assertEquals(declaration.compatibleRange, existingRange, packageKey);
		}
		rangesByPackage.set(packageKey, declaration.compatibleRange);
	}

	assertDeclaredMajor(declarationsByAlias, "@modelcontextprotocol/client", 2);
	assertDeclaredMajor(declarationsByAlias, "@modelcontextprotocol/server", 2);
	assertDeclaredMajor(declarationsByAlias, "zod", 4);
	parseWranglerTask(config.tasks.wrangler);
});

Deno.test("graph entrypoint enumeration includes all source and test modules", async () => {
	const entrypoints = await collectSupportedTypeScriptEntrypoints();
	assertEquals(entrypoints.includes("src/model_context/model_context.test.ts"), true);
	assertEquals(entrypoints.includes("tests/runtime/main.test.ts"), true);
	assertEquals(entrypoints.includes("main.ts"), true);
	assertEquals(entrypoints.includes("serverless.ts"), true);
});

Deno.test("supported graphs preserve dependency major and prerelease invariants", async () => {
	const config = DenoConfigSchema.parse(JSON.parse(await Deno.readTextFile("deno.jsonc")));
	const wranglerDeclaration = parseWranglerTask(config.tasks.wrangler);
	const entrypoints = [...await collectSupportedTypeScriptEntrypoints(), wranglerDeclaration.specifier];
	const packageVersions = await collectResolvedPackageVersions(entrypoints);

	assertPackageMajor(packageVersions, packageKey(PackageRegistry.Npm, "@modelcontextprotocol/server"), 2);
	assertPackageMajor(packageVersions, packageKey(PackageRegistry.Npm, "@modelcontextprotocol/client"), 2);
	assertEquals(packageVersions.has(packageKey(PackageRegistry.Npm, "@modelcontextprotocol/sdk")), false);
	assertPackageMajor(packageVersions, packageKey(PackageRegistry.Npm, "zod"), 4);
	assertPackageMajor(packageVersions, packageKey(PackageRegistry.Jsr, "@std/assert"), 1);
	assertNoDuplicateMajors(packageVersions);
	assertNoUnexpectedPrereleases(packageVersions);
});

Deno.test("resolved version parsing recognizes prerelease before build metadata", () => {
	assertEquals(ResolvedVersionSchema.parse("1.0.0-rc.1+build-foo").prerelease, "rc.1");
});

Deno.test("resolved version parsing ignores hyphens in build metadata", () => {
	assertEquals(ResolvedVersionSchema.parse("1.0.0+build-foo").prerelease, null);
});

Deno.test("resolved graph policy rejects an undocumented prerelease", () => {
	const packageIdentity = packageKey(PackageRegistry.Npm, "example");
	assertThrows(
		() => assertNoUnexpectedPrereleases(new Map([[packageIdentity, new Set(["1.0.0-rc.1"])]])),
		Error,
		`${packageIdentity}@1.0.0-rc.1`,
	);
});

Deno.test("resolved graph policy rejects duplicate package majors", () => {
	const packageIdentity = packageKey(PackageRegistry.Npm, "example");
	assertThrows(
		() => assertNoDuplicateMajors(new Map([[packageIdentity, new Set(["1.0.0", "2.0.0"])]])),
		Error,
		packageIdentity,
	);
});

Deno.test("resolved graph policy distinguishes package registries", () => {
	assertNoDuplicateMajors(
		new Map([
			[packageKey(PackageRegistry.Npm, "example"), new Set(["1.0.0"])],
			[packageKey(PackageRegistry.Jsr, "example"), new Set(["2.0.0"])],
		]),
	);
});

function npmPackage(packageName: string, subpath = ""): DirectImportIdentity {
	return { packageName, registry: PackageRegistry.Npm, subpath };
}

function jsrPackage(packageName: string, subpath = ""): DirectImportIdentity {
	return { packageName, registry: PackageRegistry.Jsr, subpath };
}

function packageKey(registry: PackageRegistry, packageName: string): PackageKey {
	return `${registry}:${packageName}`;
}

function packageIdentity(declaration: ReturnType<typeof parseCompatiblePackageSpecifier>): DirectImportIdentity {
	return {
		packageName: declaration.packageName,
		registry: declaration.registry,
		subpath: declaration.subpath,
	};
}

function parseCompatiblePackageSpecifier(specifier: string) {
	const match = /^(npm|jsr):((?:@[^/@]+\/)?[^/@]+)@\^((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))(\/.*)?$/
		.exec(specifier);
	const [registry, packageName, version, subpath] = CompatibleSpecifierCapturesSchema.parse(match?.slice(1, 5));
	return {
		compatibleRange: `^${version}`,
		major: Number(version.slice(0, version.indexOf("."))),
		packageName,
		registry,
		specifier,
		subpath: subpath ?? "",
	};
}

function parseWranglerTask(task: string) {
	const packageArguments = task.split(/\s+/).filter((argument) => argument.startsWith("npm:"));
	const [specifier] = z.tuple([z.string()]).parse(packageArguments);
	const declaration = parseCompatiblePackageSpecifier(specifier);
	assertEquals(
		packageIdentity(declaration),
		npmPackage("wrangler"),
		"The wrangler task must contain one compatible npm:wrangler package argument",
	);
	return declaration;
}

function assertDeclaredMajor(
	declarationsByAlias: ReadonlyMap<string, ReturnType<typeof parseCompatiblePackageSpecifier>>,
	alias: string,
	expectedMajor: number,
): void {
	const declaration = declarationsByAlias.get(alias);
	assertEquals(declaration?.major, expectedMajor, alias);
}

async function collectSupportedTypeScriptEntrypoints(): Promise<string[]> {
	const entrypoints: string[] = [...ROOT_ENTRYPOINTS];
	for (const root of SOURCE_AND_TEST_ROOTS) {
		entrypoints.push(...await collectTypeScriptFiles(root));
	}
	return entrypoints.sort();
}

async function collectTypeScriptFiles(directory: string): Promise<string[]> {
	const paths: string[] = [];
	for await (const entry of Deno.readDir(directory)) {
		const path = `${directory}/${entry.name}`;
		if (entry.isDirectory) {
			paths.push(...await collectTypeScriptFiles(path));
		} else if (entry.isFile && entry.name.endsWith(".ts")) {
			paths.push(path);
		}
	}
	return paths;
}

async function collectResolvedPackageVersions(
	entrypoints: readonly string[],
): Promise<Map<PackageKey, Set<string>>> {
	const packageVersions = await collectResolvedJsrVersions();
	for (const entrypoint of entrypoints) {
		const output = await new Deno.Command(Deno.execPath(), {
			args: ["info", "--json", "--frozen", "--no-remote", entrypoint],
			stdout: "piped",
			stderr: "piped",
		}).output();
		assertEquals(output.code, 0, new TextDecoder().decode(output.stderr));

		const info = DenoInfoSchema.parse(JSON.parse(new TextDecoder().decode(output.stdout)));
		for (const packageValue of Object.values(info.npmPackages)) {
			addResolvedVersion(
				packageVersions,
				packageKey(PackageRegistry.Npm, packageValue.name),
				packageValue.version.version,
			);
		}
	}
	return packageVersions;
}

async function collectResolvedJsrVersions(): Promise<Map<PackageKey, Set<string>>> {
	const lock = DenoLockSchema.parse(JSON.parse(await Deno.readTextFile("deno.lock")));
	const packageVersions = new Map<PackageKey, Set<string>>();
	for (const resolvedPackage of Object.keys(lock.jsr)) {
		const match = /^((?:@[^/@]+\/)?[^/@]+)@(.+)$/.exec(resolvedPackage);
		const [packageName, version] = ResolvedJsrPackageCapturesSchema.parse(match?.slice(1, 3));
		addResolvedVersion(packageVersions, packageKey(PackageRegistry.Jsr, packageName), version.version);
	}
	return packageVersions;
}

function addResolvedVersion(
	packageVersions: Map<PackageKey, Set<string>>,
	packageIdentity: PackageKey,
	version: string,
): void {
	const versions = packageVersions.get(packageIdentity) ?? new Set<string>();
	versions.add(version);
	packageVersions.set(packageIdentity, versions);
}

function assertPackageMajor(
	packageVersions: ReadonlyMap<PackageKey, ReadonlySet<string>>,
	packageIdentity: PackageKey,
	expectedMajor: number,
): void {
	const versions = packageVersions.get(packageIdentity) ?? new Set<string>();
	const majors = new Set([...versions].map((version) => ResolvedVersionSchema.parse(version).major));
	assertEquals(majors, new Set([expectedMajor]), packageIdentity);
}

function assertNoDuplicateMajors(packageVersions: ReadonlyMap<PackageKey, ReadonlySet<string>>): void {
	for (const [packageIdentity, versions] of packageVersions) {
		const majors = new Set([...versions].map((version) => ResolvedVersionSchema.parse(version).major));
		if (majors.size > 1) {
			throw new Error(`Unexpected duplicate majors for ${packageIdentity}: ${[...majors].sort().join(", ")}`);
		}
	}
}

function assertNoUnexpectedPrereleases(packageVersions: ReadonlyMap<PackageKey, ReadonlySet<string>>): void {
	const prereleasePackageIdentities = new Set<PackageKey>();
	for (const [packageIdentity, versions] of packageVersions) {
		for (const version of versions) {
			const parsedVersion = ResolvedVersionSchema.parse(version);
			if (parsedVersion.prerelease === null) {
				continue;
			}

			if (!DOCUMENTED_PRERELEASE_PACKAGES.has(packageIdentity)) {
				throw new Error(`Unexpected prerelease package: ${packageIdentity}@${parsedVersion.version}`);
			}
			prereleasePackageIdentities.add(packageIdentity);
		}
	}

	const documentedPackages = [...DOCUMENTED_PRERELEASE_PACKAGES]
		.map(([packageIdentity, justification]) => `${packageIdentity} (${justification})`)
		.join(", ");
	assertEquals(
		prereleasePackageIdentities,
		new Set(DOCUMENTED_PRERELEASE_PACKAGES.keys()),
		`Documented prerelease packages: ${documentedPackages}`,
	);
}
