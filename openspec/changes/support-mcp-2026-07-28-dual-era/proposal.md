## Why

The current MCP server is implemented with the v1 TypeScript SDK and can negotiate only initialization-based
protocol revisions through `2025-11-25`. MCP `2026-07-28` removes initialization and protocol sessions, requires
self-contained request metadata and HTTP routing headers, and introduces a different result envelope, while the
current Codex client still requires the legacy lifecycle; the service therefore needs dual-era support rather than
a modern-only cutover.

## What Changes

- Replace the monolithic MCP TypeScript SDK v1 dependency with the official split v2 server and client packages.
- Serve MCP `2026-07-28` and initialization-based 2025 revisions from one shared MCP application factory over both
  Streamable HTTP and stdio.
- Use the v2 Web Standard HTTP entry to provide `server/discover`, per-request protocol metadata, standard header
  validation, protocol-version errors, result discriminators, and required cache hints while preserving direct JSON
  responses and request isolation.
- Preserve legacy stateless HTTP and stdio behavior for Codex and other clients that still send `initialize` and
  `notifications/initialized`.
- Define the model-context tool with concrete input and output schemas and continue extracting only the existing
  Codex turn metadata from request-local `_meta`.
- Refactor the hosted body-size boundary so it buffers each request once, preserves timeout and cancellation, and
  delegates era-specific protocol parsing and error projection to the SDK.
- Replace initialization-only smoke measurements with explicit modern and legacy protocol coverage, and add
  conformance checks for modern headers, discovery, results, errors, and cache fields.
- Remove JSON-RPC batch handling from the hosted MCP endpoint contract because the `2026-07-28` Streamable HTTP
  binding requires one request or notification per POST.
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
- Dependencies: replace `@modelcontextprotocol/sdk` v1 imports with the official v2 server and client packages;
  retain the existing Web Standard runtime model and avoid adding a framework.
- Tests and documentation: update unit and integration fixtures, hosted smoke metrics, deployment assertions,
  `README.md`, `ARCHITECTURE.md`, and the affected OpenSpec requirements.
- Compatibility: existing tool names, resource URI, normalized response fields, production unauthenticated mode,
  custom bearer configuration, and legacy Codex behavior remain supported.
