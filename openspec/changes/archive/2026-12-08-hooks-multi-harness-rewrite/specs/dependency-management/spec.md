## ADDED Requirements

### Requirement: Direct dependency intent is centralized in the root manifest

The repository MUST declare every direct runtime, test, and tooling dependency once in the root `package.json` with an
explicit compatible range, source modules and scripts MUST consume those declarations without repeating versioned
specifiers, and the repository MUST provide a command that reports newer stable releases without mutating the manifest
or the lockfile.

#### Scenario: Direct dependency inventory is inspected
- **WHEN** the root manifest dependencies and devDependencies are enumerated
- **THEN** every directly selected package and its range appear exactly once, and no source file contains a versioned
  package specifier

#### Scenario: Dependency freshness is audited
- **WHEN** a maintainer runs the documented dependency-audit command
- **THEN** it reports direct dependencies with newer stable releases and leaves source, manifest, and lock state
  unchanged

#### Scenario: Deterministic validation runs without registry access
- **WHEN** formatting, linting, type checking, tests, or bundle checks execute against an installed dependency tree and
  a frozen lockfile
- **THEN** none of those gates requires the registry-freshness result to remain current

### Requirement: Dependency refreshes pin one reviewed stable snapshot

An intentional dependency refresh MUST inventory every direct declaration, select the latest stable non-prerelease
release available at the start of implementation, and update compatible ranges and the lockfile as one reviewed
snapshot. A direct dependency already at that release MUST be recorded as reviewed even when its declaration does not
change.

#### Scenario: Latest stable versions are selected
- **WHEN** the dependency refresh begins
- **THEN** registry metadata is captured for every direct dependency before any declaration or lockfile is updated

#### Scenario: A prerelease is newer than the stable release
- **WHEN** a registry exposes a newer canary, beta, release-candidate, or other prerelease
- **THEN** the refresh retains the latest stable release unless a separate approved change explicitly adopts the
  prerelease

#### Scenario: A dependency is already current
- **WHEN** the selected stable version equals the committed range and resolution
- **THEN** the dependency is included in the reviewed inventory without generating an artificial source change

### Requirement: Runtime schema and toolchain majors stay compatible with the Node baseline

The resolved graph MUST use the declared Node.js baseline, one supported Zod major for every repository-owned schema,
one TypeScript major shared by the compiler, esbuild, and Vitest, and one Biome major for formatting and lint, and MUST
NOT retain a second copy of a schema library across bundle boundaries. `@types/node` MUST track the declared Node.js
baseline major so the type checker cannot accept an API the supported runtime lacks, and the pinned TypeScript major
MUST be one that exposes the compiler API the architecture gate consumes.

#### Scenario: Bundle dependency graph is inspected
- **WHEN** any committed bundle is rebuilt from its adapter entry
- **THEN** it carries no second schema library, and the Pi extension bundle carries neither `zod` nor `neverthrow`

#### Scenario: A newer compiler major is published
- **WHEN** the registry's newest TypeScript major no longer exposes a source-text compiler API, so the architecture gate
  could not parse sources
- **THEN** the repository keeps the newest major that does expose it, records the reason, and `deps:audit` reports the
  newer release without any gate silently losing its syntax-tree input

#### Scenario: Node.js types major is selected
- **WHEN** `@types/node` is declared in the root manifest
- **THEN** its major follows the declared `engines.node` baseline rather than the registry's newest types release

#### Scenario: Toolchain majors are compared
- **WHEN** the installed TypeScript, esbuild, and Biome versions are read
- **THEN** each toolchain resolves a single major and the TypeScript type check uses the same major as the build

#### Scenario: Stale major survives a refresh
- **WHEN** the committed lockfile resolves an unexpected duplicate major for Zod or TypeScript
- **THEN** review rejects the refresh and identifies the unexpected package family

### Requirement: Lockfile regeneration is reproducible from the committed manifest

The lockfile MUST be regenerated from the reviewed manifest, MUST contain exact resolutions with integrity data, and
MUST pass an immutable install after generation. Review MUST distinguish required transitive churn from removed,
prerelease, or stale-major packages.

#### Scenario: Lockfile is regenerated
- **WHEN** all direct declarations are final
- **THEN** one resolution pass produces exact entries for every dependency without hand-edited records

#### Scenario: Immutable install runs
- **WHEN** continuous integration installs with the committed lockfile in immutable mode
- **THEN** installation succeeds without changing the manifest or the lockfile

#### Scenario: Unexpected package appears
- **WHEN** the install graph contains a package that no reviewed declaration requires
- **THEN** review rejects the change and names the unexpected package

### Requirement: Dependency upgrades preserve hook and evaluation behavior

The upgraded dependency graph MUST preserve the repository's hook injection, dedupe, envelope, disclosure policy,
error, and evaluation contracts for all three harnesses, and every committed bundle MUST continue to build and run
without runtime dependencies.

#### Scenario: Repository validation runs after the upgrade
- **WHEN** formatting, linting, type checking, both test projects, coverage gates, and the bundle check execute
- **THEN** every existing behavior and coverage requirement remains satisfied with the upgraded graph

#### Scenario: Hook bundles are rebuilt
- **WHEN** `pnpm run build` runs after the refresh
- **THEN** all three bundles are produced and the bundle check reports no drift

#### Scenario: Evaluation tooling runs
- **WHEN** a contributor runs the disclosure evaluation for one harness
- **THEN** the runner starts, grades, and reports identically to the pre-refresh behavior

### Requirement: Distribution bundles carry no runtime dependencies

The build MUST emit every distribution artifact as a single-file ESM bundle whose only imports are Node built-ins, and
no distribution artifact MUST require a package manager or an installed dependency tree at load time.

#### Scenario: Bundle is inspected for external imports
- **WHEN** a committed bundle's import statements are parsed
- **THEN** every import is a `node:` built-in and no bare package specifier remains

#### Scenario: Bundle is executed in a bare directory
- **WHEN** a committed bundle runs from a directory that contains no `node_modules`
- **THEN** it processes its input and produces its output envelope

### Requirement: Repository TypeScript tooling executes through one pinned dev-only loader

The repository MUST execute its TypeScript tooling — the architecture gate, the single build/sync/check command, and the
evaluation entrypoint — through exactly one TypeScript loader
declared as a devDependency (`tsx`), invoked by the `package.json` scripts, because Node's native type stripping
cannot execute the repository's native string enums. The loader MUST resolve from the committed lockfile, MUST NOT be
required by any distribution artifact or user install, and MUST NOT introduce a compile-before-run step into any
validation command.

#### Scenario: Tooling script is executed
- **WHEN** a contributor runs `pnpm run lint`, `pnpm run build`, `pnpm run check:bundles`, or `pnpm run eval:disclosure`
- **THEN** the corresponding TypeScript program executes directly through the pinned `tsx` loader with no preceding
  compilation step

#### Scenario: Distribution artifact is inspected
- **WHEN** a committed bundle or an installed package is loaded
- **THEN** it references no TypeScript loader and no `node_modules` entry

#### Scenario: Second loader is proposed
- **WHEN** a change adds another TypeScript execution mechanism, such as `ts-node`, `tsimp`, a `dist-tools/`
  compilation phase, or `--experimental-strip-types`
- **THEN** the change is rejected in favor of the single pinned loader

### Requirement: Dependency and runtime audits use platform commands

The repository MUST provide a `deps:audit` command that reports newer stable releases without mutating the manifest or
lockfile, MUST enforce the declared Node.js baseline at install time through `.npmrc` `engine-strict=true` rather than a
hand-rolled checker, and MUST NOT ship duplicate-major or engine-check scripts of its own. Every audit MUST be runnable
without registry write access.

#### Scenario: Dependency audit runs
- **WHEN** a maintainer runs `pnpm run deps:audit`
- **THEN** it delegates to `pnpm outdated`, lists direct dependencies with newer stable releases, and leaves source,
  manifest, and lock state unchanged

#### Scenario: Duplicate major is reviewed
- **WHEN** a dependency refresh resolves two majors for Zod, TypeScript, esbuild, or Biome
- **THEN** review rejects the change and names the package family, because the repository keeps no duplicate-major script

#### Scenario: Unsupported Node.js version is detected
- **WHEN** `pnpm install` runs under a Node.js version outside `engines.node`
- **THEN** `engine-strict=true` fails the install with the running and required versions before any validation script runs

### Requirement: Node.js runtime baseline is declared and enforced

The repository MUST declare a minimum supported Node.js version, MUST fail validation below that version, and the
declared baseline MUST be the same version used by continuous integration for bundling, testing, and evaluation.

#### Scenario: Manifest declares the baseline
- **WHEN** the root manifest is read
- **THEN** its `engines.node` range states the minimum supported version and the CI configuration uses a version inside
  that range

#### Scenario: Unsupported runtime installs dependencies
- **WHEN** a contributor runs `pnpm install` on a Node.js version below the declared baseline
- **THEN** `engine-strict=true` refuses the install instead of producing misleading validation failures

## REMOVED Requirements

### Requirement: Direct dependency intent is centralized and auditable

### Requirement: Dependency refreshes select one reviewed stable snapshot

### Requirement: Shared schema and protocol libraries converge on supported major versions

### Requirement: Lockfile regeneration is reproducible and scoped

### Requirement: Dependency upgrades preserve supported runtime behavior
