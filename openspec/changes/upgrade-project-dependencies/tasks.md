## 1. Establish the Upgrade Baseline

- [x] 1.1 Confirm `support-mcp-2026-07-28-dual-era` is implemented and validated, and verify that its starting graph
  uses the official split MCP v2 server/client packages with modern and legacy regression coverage.
- [x] 1.2 Enumerate every direct import mapping and executable package specifier, query the latest stable registry
  releases, and capture one dated implementation snapshot including dependencies that require no version change.
- [x] 1.3 Add a failing dependency-graph integration assertion that parses `deno info --json` with a concrete schema
  and detects the monolithic MCP v1 package, prohibited Zod 3 resolutions, and missing split MCP v2 packages.

## 2. Centralize and Upgrade Direct Declarations

- [x] 2.1 Update stale direct mappings in `deno.jsonc` to compatible ranges anchored at the reviewed stable snapshot,
  and retain already-current split MCP server/client, Zod, neverthrow, and `@std/path` mappings without artificial
  source changes.
- [x] 2.2 Add Wrangler as a named `deno.jsonc` task, replace versioned `npm:wrangler` literals in deployment and
  bundle paths with that task, and update command-construction tests without exporting package-private details.
- [x] 2.3 Add and document an opt-in `deps:outdated` task using `deno outdated --latest --recursive`, and keep it
  outside the deterministic `fmt`, `lint`, `check`, `test`, and coverage task graph.
- [x] 2.4 Search production code, tests, configuration, and executable arguments for remaining directly versioned
  package specifiers and either replace them with the central declaration or document why they are not direct
  project dependencies.

## 3. Regenerate and Constrain the Resolved Graph

- [x] 3.1 Regenerate `deno.lock` once from the reviewed declarations and every supported runtime, deployment, smoke,
  evaluation, lint, and test entrypoint rather than hand-editing transitive records.
- [x] 3.2 Review the lockfile and `deno info --json` graph for exact split MCP v2 and Zod 4 resolutions, removal of
  the monolithic MCP v1 package and Zod 3, absence of unexpected prereleases, and explanations for any remaining
  duplicate major version.
- [x] 3.3 Run frozen dependency caching for all supported entrypoints and verify that neither `deno.jsonc` nor
  `deno.lock` changes.

## 4. Update Documentation and Dependency-Sensitive Contracts

- [x] 4.1 Update `README.md` with the dependency freshness command, its network-dependent and non-mutating semantics,
  and the distinction between compatible ranges and exact lockfile resolutions.
- [x] 4.2 Verify `ARCHITECTURE.md` and MCP/deployment dependency references describe the split MCP v2 packages, the
  single Zod 4 schema boundary, and the process-only versus serverless import separation; update only stale text.
- [x] 4.3 Update deployment and packaging assertions to consume centralized dependency declarations while
  continuing to reject `node:process`, stdio transports, `nodejs_compat`, and stale monolithic MCP imports from the
  serverless graph.

## 5. Validate the Upgrade

- [x] 5.1 Run `deno task fmt`, `deno task lint`, and `deno task check`, then resolve all formatter, lint, schema, and
  dependency type errors without suppressions.
- [x] 5.2 Run `deno task test:unit` and `deno task coverage:unit`, and verify at least 90 percent line, branch, and
  function coverage for unit code.
- [x] 5.3 Run `deno task test:integration` and `deno task coverage:integration`, including dependency-graph, modern and
  legacy MCP, deployment-manifest, process-entrypoint, and Cloudflare bundle coverage at the 80 percent thresholds.
- [x] 5.4 Run the applicable hosted, Codex, plugin, and MCP conformance smoke paths when their external prerequisites
  are available, and record any unavailable external validation separately from deterministic local results.
- [x] 5.5 Re-run the non-mutating dependency freshness audit, compare it with the dated implementation snapshot, and
  review the final diff to ensure it contains only intentional source, test, documentation, declaration, and
  generated lockfile changes.
