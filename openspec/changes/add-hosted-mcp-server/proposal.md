## Why

The current model-context server depends on environment variables visible only to a local stdio
process, which makes installation path-sensitive and requires every user to provide a Deno runtime.
Current Codex versions now attach the effective model and reasoning effort to each MCP `tools/call`
request, while stateless Streamable HTTP allows the same capability to run remotely without a
persistent connection or server-side session.

## What Changes

- Add a hosted, stateless Streamable HTTP endpoint for the model-context MCP server.
- Provide native deployment adapters, configuration, and verification for both Deno Deploy and
  Cloudflare Workers.
- Define one validated, platform-neutral hosted application configuration contract and limit
  platform-specific configuration to deployment packaging, routing, and binding declarations.
- Read Codex model and reasoning data from `params._meta["x-codex-turn-metadata"]` on `tools/call`
  requests.
- Return direct JSON responses without issuing `MCP-Session-Id`, maintaining an SSE connection, or
  relying on in-memory routing state.
- Refactor MCP registration and context resolution behind transport-neutral interfaces so stdio and
  Streamable HTTP share the same tool contract and normalization logic.
- Keep local stdio, including its file and environment providers, as a long-term supported transport
  and preserve model-free fallback behavior when explicit context is absent.
- Make hosted Streamable HTTP the default MCP transport installed by the Codex Plugin while
  documenting local stdio as a supported alternative.
- Treat the model-context tool as the canonical hosted query surface because current Codex
  `resources/read` requests do not carry turn metadata.
- Minimize hosted metadata exposure by extracting only the model and reasoning fields and by not
  logging or persisting the complete Codex turn metadata payload.
- Add transport, metadata, deployment, and compatibility tests and document hosted operation,
  authentication, privacy, and local fallback behavior.

## Capabilities

### New Capabilities

- `hosted-mcp-deployment`: Defines stateless Streamable HTTP behavior, hosted runtime constraints,
  request isolation, security controls, and deployment verification.

### Modified Capabilities

- `coding-agent-model-context`: Adds MCP request metadata as a first-class explicit context source
  and defines hosted tool behavior, source precedence, and trust boundaries.

## Impact

- Affects `src/server.ts`, `src/context.ts`, transport entry points, Deno tasks/imports, tests,
  `README.md`, and `ARCHITECTURE.md`.
- Adds a Web Standard Streamable HTTP transport path while retaining the current stdio path.
- Adds first-class Deno Deploy and Cloudflare Workers deployment targets backed by the same shared
  Web Standard request handler.
- Adds platform-specific deployment manifests that map native secret and environment bindings into
  one shared hosted runtime configuration schema.
- Establishes a transport-adapter boundary and makes Streamable HTTP the Codex Plugin default while
  retaining local stdio as a first-class supported deployment target.
- Introduces a hosted endpoint and its authentication, origin validation, rate limiting, logging,
  and deployment configuration.
- Invalidates the local-only premise in the active `add-codex-plugin-distribution` change. That
  change must be revised or superseded before implementation so plugin distribution does not
  continue to require a bundled Deno stdio server as the only model-context path.
