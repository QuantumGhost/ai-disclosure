## Context

The project uses Deno import mappings for runtime and test libraries, but the Wrangler executable specifier is
embedded separately in deployment code and integration tests. The archived
`support-mcp-2026-07-28-dual-era` change already owns and completed the behaviorally significant migration to the
official split MCP v2 packages and repository-wide Zod 4 schemas. This change treats that graph and its protocol
tests as a baseline to preserve rather than repeating migration work.

The implementation snapshot taken on 2026-07-29 selected these latest stable releases: MCP server/client `2.0.0`,
Zod `4.4.3`, JOSE `6.2.4`, neverthrow `8.2.0`, `@std/assert` `1.0.19`, `@std/path` `1.1.6`, and Wrangler `4.115.0`.
MCP server/client, Zod, neverthrow, and `@std/path` were already current; JOSE, `@std/assert`, and Wrangler require
declaration or executable updates. This dated snapshot remains fixed for the implementation even if registries
publish another release while work is in progress.

The repository must continue to support Deno, Deno Deploy, and Cloudflare Workers without `nodejs_compat`. It must
also retain its explicit error boundaries, concrete Zod parsing rules, package visibility constraints, and existing
unit and integration coverage thresholds.

## Goals / Non-Goals

**Goals:**

- Upgrade every directly declared runtime, test, deployment, and tooling dependency to a reviewed latest stable
  release in one coherent lockfile transition.
- Preserve the prerequisite change's split MCP v2 and single-Zod-4 graph as explicit final-state invariants.
- Make `deno.jsonc` the single source of version intent, including executable tooling such as Wrangler.
- Preserve all existing application, protocol, security, observability, deployment, and package-boundary behavior.
- Provide deterministic checks for the resolved dependency graph and an explicit, opt-in freshness audit.

**Non-Goals:**

- Reimplement MCP protocol behavior already owned by `support-mcp-2026-07-28-dual-era`.
- Adopt prerelease, canary, release-candidate, or unbounded dependency ranges.
- Add a framework, change public APIs, or redesign domain schemas merely to use new library features.
- Force continuously moving registry freshness into offline formatting, checking, testing, or coverage gates.
- Remove a transitive duplicate that is unavoidable, runtime-isolated, and documented by its owning dependency.

## Decisions

### Sequence after the MCP dual-era migration

Require the archived `support-mcp-2026-07-28-dual-era` result as this change's starting point. This keeps protocol
negotiation, request envelopes, transport adapters, Codex compatibility, and the Zod 4 schema migration in the
change whose specs and implementation own them. This change verifies those final graph invariants while refreshing
only the remaining stale direct dependencies and centralized tooling declarations.

Combining both active changes was rejected because it would mix a large externally visible protocol migration with
mechanical dependency and schema API work. Updating the monolithic SDK to its latest v1 release first was rejected
because that state would be immediately removed and would add validation without reducing migration risk.

### Take one stable-version snapshot at implementation start

Inventory every direct import mapping and executable package specifier, query its stable registry release, and record
the selected versions in the implementation notes before modifying the graph. Use compatible ranges anchored at
those reviewed releases and commit exact resolutions through `deno.lock`. If a new stable release appears during the
implementation, keep the recorded snapshot unless it fixes a blocking defect or security issue.

This makes "latest" reproducible for the change instead of chasing a moving registry target. Using unbounded ranges
or regenerating the lockfile repeatedly was rejected because review could no longer attribute transitive churn to a
specific direct-dependency decision.

### Centralize direct version intent in `deno.jsonc`

Keep runtime, test, and MCP imports behind named Deno import mappings. Put Wrangler's sole versioned package
specifier in a named `wrangler` task and invoke that task from deployment and bundle commands. Deno does not apply
an import-map alias to a CLI entrypoint, while its npm-binary invocation requires the versioned `npm:` specifier;
the named task centralizes that constraint without a repository-local executable wrapper or duplicated version
intent. Provide an opt-in dependency audit task that runs `deno outdated --latest --recursive` for mapped
dependencies and a focused registry reporter for the versioned Wrangler task; it reports registry freshness but
remains outside deterministic validation tasks.

Wrangler `4.115.0` was newer than Deno's default minimum dependency age when the snapshot was taken. The named task
therefore disables that age filter for this reviewed package invocation; the committed compatible range, exact
lockfile resolution, and frozen graph checks remain the reproducibility controls.

A repository-local dependency catalog or executable wrapper was rejected because Deno configuration already owns
resolution and a second catalog would create synchronization code. Retaining versioned executable strings in
multiple test and source files was rejected because those occurrences represent one semantic dependency and must
change together.

### Preserve the MCP v2 and Zod 4 baseline as graph invariants

Do not revise repository schemas or MCP protocol code merely because this change audits their dependencies. Instead,
assert that every supported graph still contains the split server and client packages, contains one Zod 4 major,
and contains neither the monolithic MCP v1 package nor Zod 3. Existing MCP and schema tests remain the behavioral
proof for the prerequisite migration.

### Regenerate and inspect the complete graph once

After all direct declarations and source migrations are complete, regenerate `deno.lock` from the supported
entrypoints. Inspect the resulting graph for the removed monolithic MCP package, Zod 3, unexpected prereleases, and
unexplained duplicate majors. Add or update an integration assertion that reads concrete `deno info --json` output
through a schema and enforces the expected MCP and Zod graph without coupling tests to unrelated transitive versions.

Hand-editing transitive lock entries was rejected because it would not produce a reproducible resolver result.
Asserting every transitive version was rejected because unrelated patch releases would create noisy tests and make
the lockfile itself cease to be the reviewed exact snapshot.

The regenerated graph contains only `@modelcontextprotocol/server@2.0.0`,
`@modelcontextprotocol/client@2.0.0`, and `zod@4.4.3` for the constrained families. It contains no monolithic MCP SDK
or Zod 3. Its only prerelease resolutions are `unenv@2.0.0-rc.24`, selected directly by Wrangler, and
`youch@4.1.0-beta.10`, selected by Wrangler's Miniflare dependency. Both are transitive deployment-tooling
dependencies, remain outside application schema exchange, and are retained because the reviewed stable Wrangler
release requires them.

### Validate from narrow schema checks to cross-runtime bundles

Run dependency-graph and command-construction tests first, then MCP unit and integration suites from the prerequisite
change, followed by full formatting, linting, tests, coverage, frozen caching, and Cloudflare bundle validation.
Deployment smoke commands may be run when credentials and reachable environments are available, but they are not a
substitute for deterministic local protocol and bundle coverage.

## Risks / Trade-offs

- [The stable registry target changes after planning] -> Take and retain one dated implementation snapshot, then
  update only for a documented blocker or security issue.
- [The prerequisite MCP change lands with different package exports] -> Re-run its status and dependency audit before
  implementation, then adapt only the import mappings and validation steps affected by the final v2 API.
- [A dependency refresh regresses the prerequisite MCP or Zod graph] -> Assert the split MCP v2 and single-Zod-4
  invariants deterministically and rerun the prerequisite protocol and schema regression suites.
- [MCP v2 publishes Node engine metadata or process-only exports] -> Use its Web Standard/workerd-compatible exports
  in shared code and prove the serverless graph through the existing Wrangler build without `nodejs_compat`.
- [A large lockfile diff hides an unintended package] -> Separate direct-declaration review from one lock regeneration
  and inspect graph invariants rather than accepting lock churn mechanically.
- [A network-based latest check makes CI nondeterministic] -> Keep freshness auditing opt-in; deterministic checks use
  the committed ranges and frozen lockfile.

## Migration Plan

1. Confirm `support-mcp-2026-07-28-dual-era` is complete and the working tree contains the split MCP v2 imports and
   its modern/legacy regression coverage.
2. Inventory all direct mappings and executable specifiers, take the stable-version snapshot, and record any no-op
   dependency whose current release is already latest.
3. Centralize version declarations in `deno.jsonc`, add the explicit freshness task, and update the stale JOSE,
   `@std/assert`, and Wrangler declarations while retaining already-current compatible ranges.
4. Regenerate the lockfile once, inspect the complete graph, then run the narrow and full validation sequence.
5. Update dependency documentation and retain the dated snapshot in the change artifacts and implementation handoff.

Rollback reverts the direct declarations, command references, deterministic inventory, documentation, and generated
lockfile as one change. There is no persisted-data, schema, protocol, or external-configuration migration.

## Open Questions

None. Exact stable versions are intentionally resolved once at implementation start rather than frozen by the
proposal date.
