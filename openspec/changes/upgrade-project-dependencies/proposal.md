## Why

The repository still declares the monolithic MCP v1 SDK and Zod 3 even though the current dependency graph already
contains Zod 4 and the official MCP v2 packages require it. Updating the complete direct dependency surface now
removes duplicate major versions, closes the gap between declared and resolved tooling versions, and establishes a
repeatable dependency-refresh contract without changing application behavior.

## What Changes

- Apply this change after `support-mcp-2026-07-28-dual-era`, which owns the protocol and transport migration from the
  monolithic MCP v1 SDK to the official split MCP v2 server and client packages.
- Raise the split MCP v2 packages, Zod, JOSE, neverthrow, Deno standard modules, Wrangler, and every other directly
  declared runtime, test, deployment, or tooling dependency to the latest stable compatible release available when
  implementation begins.
- Migrate repository-owned schemas and tests from Zod 3 to Zod 4 APIs and types, including recursive JSON record
  schemas, while preserving boundary parsing and error-projection behavior.
- Regenerate the Deno lockfile from the reviewed direct dependency declarations and remove obsolete Zod 3 and
  monolithic MCP v1 resolutions when no retained dependency requires them.
- Update dependency-sensitive deployment assertions and documentation, then validate the Deno, Deno Deploy, and
  Cloudflare Workers graphs through the existing checks, tests, coverage gates, and bundle verification.
- Add an auditable dependency inventory and freshness check so future upgrades distinguish direct declarations from
  transitive lockfile churn, surface stale declarations, and fail on unintended duplicate major versions.

## Capabilities

### New Capabilities

- `dependency-management`: Defines the repository's direct-dependency inventory, stable-version refresh policy,
  single-major expectations, lockfile reproducibility, and cross-runtime validation requirements.

### Modified Capabilities

None. The MCP protocol behavior changes remain specified by `support-mcp-2026-07-28-dual-era`; this change preserves
the established runtime, deployment, authentication, and model-context contracts.

## Impact

- Configuration and lock state: `deno.jsonc`, `deno.lock`, and dependency-version assertions in deployment tests.
- Runtime and test schemas: Zod imports and schema construction throughout `src/` and `tests/`, with concentrated
  migration work in recursive JSON schemas and MCP tool input/output schemas.
- MCP integration: the split v2 server/client dependency mappings produced by the prerequisite dual-era change and
  their Deno and Cloudflare-compatible import boundaries.
- Tooling and deployments: Wrangler invocation constants, Deno standard modules, smoke utilities, bundles, coverage,
  and documentation that records supported development commands.
- External contracts: no intentional changes to endpoints, process modes, authentication, tool names, resource URIs,
  normalized model-context values, telemetry fields, or deployment targets.
