## Why

The current MCP server is implemented with the v1 TypeScript SDK and can negotiate only initialization-based
protocol revisions through `2025-11-25`. MCP `2026-07-28` removes initialization and protocol sessions, requires
self-contained request metadata and HTTP routing headers, and introduces a different result envelope, while the
current Codex client still requires the legacy lifecycle; the service therefore needs dual-era support rather than
a modern-only cutover.

## What Changes

- Replace the monolithic MCP TypeScript SDK v1 dependency with the official split v2 server and client packages.
- Upgrade repository-owned schemas from Zod 3 to Zod 4 because the v2 server's Standard Schema JSON contract is
  not satisfied by Zod 3; this change owns that migration so MCP schemas remain direct, concrete validators.
- Serve MCP `2026-07-28` and initialization-based 2025 revisions from one shared MCP application factory over both
  Streamable HTTP and stdio.
- Use the v2 Web Standard HTTP entry to provide `server/discover`, per-request protocol metadata, standard header
  validation, protocol-version errors, result discriminators, and required cache hints while preserving direct JSON
  responses for modern requests and request isolation.
- Preserve legacy stateless HTTP and stdio behavior for Codex and other clients that still send `initialize` and
  `notifications/initialized`.
- Define the model-context tool with concrete input and output schemas and continue extracting only the existing
  Codex turn metadata from request-local `_meta`.
- Refactor the hosted body-size boundary so it buffers each request once, preserves timeout and cancellation, and
  delegates era-specific protocol parsing and error projection to the SDK, except for two narrow endpoint policies:
  rejecting top-level JSON arrays in every era and rejecting an SDK-classified modern request that omits
  `MCP-Protocol-Version`. Legacy requests are unaffected by the modern-header policy.
- Replace initialization-only smoke measurements with explicit modern and legacy protocol coverage, add modern
  protocol-contract fixtures for headers, discovery, results, errors, and cache fields, and run applicable official
  conformance scenarios for the legacy era supported by the current conformance runner.
- Remove JSON-RPC batch handling from the hosted MCP endpoint contract. The bounded-body HTTP boundary rejects any
  top-level JSON array with `-32600` before SDK dispatch and executes no elements in either protocol era.
- Keep the existing `none` and custom HS256 bearer authentication modes unchanged. Standards-based MCP OAuth
  protected-resource discovery, audience validation, and scope challenges remain a separate change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `hosted-mcp-deployment`: Serve modern `2026-07-28` and legacy initialization-based requests on the same stateless
  Streamable HTTP endpoint with era-correct validation, discovery, results, and errors.
- `runtime-entrypoints`: Start a dual-era stdio server while retaining the existing default and explicit process
  entrypoint contracts and Cloudflare-compatible serverless graph.
- `coding-agent-model-context`: Advertise concrete tool input and output schemas and resolve Codex metadata from the
  request-local metadata exposed by either protocol era without changing the normalized response domain.

## Impact

- Affected packages: `src/mcp`, `src/hosted`, `src/process`, `src/smoke`, and `src/evaluation`.
- Affected integration surfaces: `main.ts` stdio mode, the shared `/mcp` hosted endpoint, Deno Deploy, Cloudflare
  Workers, self-hosted Deno, the Codex Plugin smoke path, and model-context evaluation discovery.
- Dependencies: replace `@modelcontextprotocol/sdk` v1 imports with the official v2 server and client packages,
  migrate repository schemas to Zod 4, retain the existing Web Standard runtime model, and avoid adding a
  framework or schema adapter.
- Tests and documentation: update unit and integration fixtures, hosted smoke metrics, deployment assertions,
  `README.md`, `ARCHITECTURE.md`, and the affected OpenSpec requirements.
- Compatibility: existing tool names, resource URI, normalized response fields, production unauthenticated mode,
  custom bearer configuration, and legacy Codex behavior remain supported.
