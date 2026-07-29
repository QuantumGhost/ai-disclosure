## Why

The prerequisite MCP change has already established the split MCP v2 and single-Zod-4 dependency graph. The
remaining direct dependencies and executable tooling still need one reviewed stable-version refresh, centralized
version intent, and deterministic graph checks. Completing that work now closes the gap between declared and
resolved tooling versions and establishes a repeatable dependency-refresh contract without changing behavior.

## What Changes

- Apply this change after `support-mcp-2026-07-28-dual-era`, which owns the protocol and transport migration from the
  monolithic MCP v1 SDK to the official split MCP v2 server and client packages.
- Verify and preserve the split MCP v2 and Zod 4 baseline while raising every remaining direct runtime, test,
  deployment, or tooling dependency to the latest stable compatible release available when implementation begins.
- Regenerate the Deno lockfile from the reviewed direct dependency declarations and verify that obsolete Zod 3 and
  monolithic MCP v1 resolutions remain absent.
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
- MCP and schema integration: preservation checks for the split v2 server/client packages and the single Zod 4
  boundary produced by the prerequisite dual-era change.
- Tooling and deployments: the centralized Wrangler task, Deno standard modules, smoke utilities, bundles, coverage,
  and documentation that records supported development commands.
- External contracts: no intentional changes to endpoints, process modes, authentication, tool names, resource URIs,
  normalized model-context values, telemetry fields, or deployment targets.
