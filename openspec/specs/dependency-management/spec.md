# dependency-management Specification

## Purpose
TBD - created by archiving change upgrade-project-dependencies. Update Purpose after archive.
## Requirements
### Requirement: Direct dependency intent is centralized and auditable

The repository MUST declare each direct runtime, test, deployment, and tooling dependency through one named import
mapping or task in `deno.jsonc`. Source modules, tests, and subprocess commands MUST consume those declarations
without repeating a versioned package specifier, and the repository MUST provide an explicit command that reports
newer stable releases without mutating declarations or the lockfile.

#### Scenario: Direct dependency inventory is inspected

- **WHEN** the import mappings, named tasks, and executable tooling references are enumerated
- **THEN** every directly selected package and its compatible version range are represented once in `deno.jsonc`

#### Scenario: Dependency freshness is audited

- **WHEN** a maintainer runs the documented dependency-audit command
- **THEN** it reports direct dependencies with newer stable releases and leaves source, configuration, and lock state
  unchanged

#### Scenario: Deterministic validation runs without registry access

- **WHEN** formatting, linting, type checking, tests, or coverage execute against a populated cache and frozen lockfile
- **THEN** none of those deterministic gates requires the registry-freshness result to remain current

### Requirement: Dependency refreshes select one reviewed stable snapshot

An intentional dependency refresh MUST inventory every direct declaration, select the latest stable non-prerelease
release available at the start of implementation, and update compatible ranges as one reviewed snapshot. A direct
dependency already at that release MUST be recorded as reviewed even when its declaration does not change.

#### Scenario: Latest stable versions are selected

- **WHEN** the dependency refresh begins
- **THEN** registry metadata is captured for every direct dependency before any declaration or lockfile is updated

#### Scenario: A prerelease is newer than the stable release

- **WHEN** a registry exposes a newer canary, beta, release-candidate, or other prerelease
- **THEN** the refresh retains the latest stable release unless a separate approved change explicitly adopts the
  prerelease

#### Scenario: A dependency is already current

- **WHEN** the selected stable version equals the committed direct range and resolution
- **THEN** the dependency is included in the reviewed inventory without generating an artificial source change

### Requirement: Shared schema and protocol libraries converge on supported major versions

The resolved application graph MUST use the official split MCP v2 server and client packages and MUST NOT retain the
monolithic MCP v1 SDK. Repository-owned schemas and MCP packages MUST resolve one supported Zod 4 major and MUST NOT
retain Zod 3 unless an unavoidable transitive dependency is explicitly documented and isolated from application
schema exchange.

#### Scenario: MCP dependency graph is inspected

- **WHEN** the resolved graph is generated from every supported entrypoint
- **THEN** it contains the selected split MCP v2 packages and no monolithic `@modelcontextprotocol/sdk` v1 package

#### Scenario: Zod dependency graph is inspected

- **WHEN** the resolved graph is generated from every supported entrypoint
- **THEN** repository and MCP schema paths resolve Zod 4 and no unexplained Zod 3 resolution remains

#### Scenario: Repository schema crosses the MCP boundary

- **WHEN** the model-context tool registers or parses its concrete input and output schemas
- **THEN** the split MCP v2 SDK accepts those Zod 4 schemas without an assertion, compatibility adapter, or duplicate
  schema model

### Requirement: Lockfile regeneration is reproducible and scoped

The lockfile MUST be regenerated from the reviewed direct declarations and supported entrypoints, MUST contain exact
resolutions and integrity data, and MUST pass frozen resolution after generation. Review and automated graph checks
MUST distinguish required transitive churn from removed, prerelease, stale-major, or otherwise unexpected packages.

#### Scenario: Lockfile is regenerated

- **WHEN** all direct declarations and compatibility edits are complete
- **THEN** one resolver pass produces exact entries for every supported entrypoint without hand-edited transitive
  records

#### Scenario: Frozen dependency resolution runs

- **WHEN** supported entrypoints are cached or checked with the committed lockfile in frozen mode
- **THEN** resolution succeeds without changing `deno.jsonc` or `deno.lock`

#### Scenario: Unexpected duplicate major appears

- **WHEN** the dependency-graph assertion finds a prohibited MCP or Zod major
- **THEN** deterministic validation fails and identifies the unexpected package family

### Requirement: Dependency upgrades preserve supported runtime behavior

The upgraded dependency graph MUST preserve the repository's existing MCP, model-context, authentication, error,
telemetry, process, deployment, and package-boundary contracts across Deno, Deno Deploy, and Cloudflare Workers. The
Cloudflare bundle MUST continue to build without `nodejs_compat` or process-only dependencies.

#### Scenario: Repository validation runs after the upgrade

- **WHEN** formatting, linting, type checking, unit tests, integration tests, and coverage gates execute
- **THEN** every existing behavior and coverage requirement remains satisfied with the upgraded graph

#### Scenario: Protocol regression suites run

- **WHEN** modern and legacy MCP clients exercise hosted and stdio adapters after the dependency refresh
- **THEN** negotiation, schemas, normalized results, failures, cancellation, and request isolation retain their
  specified behavior

#### Scenario: Cloudflare bundle is built

- **WHEN** Wrangler bundles `serverless.ts` with the upgraded dependencies
- **THEN** the bundle succeeds without `nodejs_compat`, `node:process`, or stdio transport code
