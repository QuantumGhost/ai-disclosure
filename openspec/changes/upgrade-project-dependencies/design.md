## Context

The project uses Deno import mappings for runtime and test libraries, but the Wrangler executable specifier is
embedded separately in deployment code and integration tests. The current configuration declares the monolithic
`@modelcontextprotocol/sdk` v1 line and Zod 3.25, while the lockfile already resolves Zod 4 for MCP and Deno tooling.
This creates two Zod majors in one graph and leaves version intent distributed across configuration and source.

The active `support-mcp-2026-07-28-dual-era` change already owns the behaviorally significant migration to the
official split MCP v2 packages. This change follows it rather than duplicating its protocol, transport, and
compatibility work. Its final state replaces the temporary Zod 3 retention described by that design with the Zod 4
line required by the split MCP packages.

The dependency audit performed on 2026-07-29 found these stable baselines: MCP server/client `2.0.0`, Zod `4.4.3`,
JOSE `6.2.4`, neverthrow `8.2.0`, `@std/assert` `1.0.19`, `@std/path` `1.1.6`, and Wrangler `4.115.0`. These values are
planning evidence, not permanent pins; implementation must take one new stable-version snapshot before editing.

The repository must continue to support Deno, Deno Deploy, and Cloudflare Workers without `nodejs_compat`. It must
also retain its explicit error boundaries, concrete Zod parsing rules, package visibility constraints, and existing
unit and integration coverage thresholds.

## Goals / Non-Goals

**Goals:**

- Upgrade every directly declared runtime, test, deployment, and tooling dependency to a reviewed latest stable
  release in one coherent lockfile transition.
- Converge repository and MCP schemas on one Zod 4 runtime and remove the monolithic MCP v1 package after the
  prerequisite protocol migration.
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

Apply `support-mcp-2026-07-28-dual-era` first and require its split server/client package graph as this change's
starting point. This keeps protocol negotiation, request envelopes, transport adapters, and Codex compatibility in
the change whose specs define them. This change then raises those MCP v2 packages to the implementation-time stable
release and performs the repository-wide Zod 4 convergence.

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

Keep runtime, test, and MCP imports behind named Deno import mappings. Add a named Wrangler mapping and invoke it by
alias from deployment and bundle commands so source files and tests no longer repeat a versioned `npm:` literal.
Provide an opt-in dependency audit task based on `deno outdated --latest --recursive`; it reports registry freshness
but remains outside deterministic validation tasks.

A repository-local dependency catalog module was rejected because Deno configuration already owns resolution and a
second catalog would create synchronization code. Retaining versioned executable strings in multiple test and source
files was rejected because those occurrences represent one semantic dependency and must change together.

### Migrate boundary schemas to Zod 4 without changing domain contracts

Update the direct Zod mapping to the selected v4 release, then resolve compiler errors by expressing v4 semantics
explicitly. Recursive JSON records must declare their string key schema, recursive `ZodType` annotations must retain
their concrete `JsonValue` output, and MCP tool schemas must remain compatible with the split v2 SDK's Standard
Schema boundary. Continue deriving external string enums with `z.nativeEnum` as required by the repository's type
safety policy, even where Zod exposes newer convenience APIs.

Tests must compare parsed outputs and projected failures rather than Zod's internal definitions or incidental error
formatting. Replacing Zod with a different validator was rejected because it would widen scope and conflict with the
existing boundary-parser policy. Keeping direct Zod 3 alongside MCP's Zod 4 was rejected because it preserves bundle
duplication and allows schema-version mismatches at integration boundaries.

### Regenerate and inspect the complete graph once

After all direct declarations and source migrations are complete, regenerate `deno.lock` from the supported
entrypoints. Inspect the resulting graph for the removed monolithic MCP package, Zod 3, unexpected prereleases, and
unexplained duplicate majors. Add or update an integration assertion that reads concrete `deno info --json` output
through a schema and enforces the expected MCP and Zod graph without coupling tests to unrelated transitive versions.

Hand-editing transitive lock entries was rejected because it would not produce a reproducible resolver result.
Asserting every transitive version was rejected because unrelated patch releases would create noisy tests and make
the lockfile itself cease to be the reviewed exact snapshot.

### Validate from narrow schema checks to cross-runtime bundles

Run Zod-focused unit tests and type checking first, then MCP unit and integration suites from the prerequisite
change, followed by full formatting, linting, tests, coverage, frozen caching, and Cloudflare bundle validation.
Deployment smoke commands may be run when credentials and reachable environments are available, but they are not a
substitute for deterministic local protocol and bundle coverage.

## Risks / Trade-offs

- [The stable registry target changes after planning] -> Take and retain one dated implementation snapshot, then
  update only for a documented blocker or security issue.
- [The prerequisite MCP change lands with different package exports] -> Re-run its status and dependency audit before
  implementation, then adapt only the import mappings and validation steps affected by the final v2 API.
- [Zod 4 changes inferred types or parsing edge cases] -> Make key/value and recursive types explicit and exercise
  every success and expected failure variant at repository boundaries.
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
3. Centralize version declarations in `deno.jsonc`, add the explicit freshness task, and update MCP, Zod, JOSE,
   neverthrow, standard-library, and Wrangler ranges together.
4. Migrate repository-owned Zod schemas and dependency-sensitive tests in small package-scoped groups, keeping
   parsing outputs and expected failure projections unchanged.
5. Regenerate the lockfile once, inspect MCP and Zod convergence, then run the narrow and full validation sequence.
6. Update dependency documentation and retain the dated snapshot in the change report or implementation handoff.

Rollback reverts the direct declarations, schema API changes, and generated lockfile as one change. There is no
persisted-data or external-configuration migration; rollback must nevertheless restore the matching prerequisite MCP
application revision so package APIs and adapters remain aligned.

## Open Questions

None. Exact stable versions are intentionally resolved once at implementation start rather than frozen by the
proposal date.
