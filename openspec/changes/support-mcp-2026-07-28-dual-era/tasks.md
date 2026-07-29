## 1. SDK v2 and Shared MCP Application

- [ ] 1.1 Replace the monolithic MCP SDK v1 import mappings and lockfile entries with compatible
  `@modelcontextprotocol/server` and `@modelcontextprotocol/client` v2 packages while retaining the existing Zod
  version
- [ ] 1.2 Adapt `src/mcp` protocol types and the shared server factory to the v2 application API without exporting
  transport-specific implementation details
- [ ] 1.3 Register `get_current_coding_agent_model` with `z.object({})` input and `ModelContextSchema` output, consume
  request-local `_meta` and cancellation context, and preserve existing structured and text responses
- [ ] 1.4 Update MCP unit tests to verify concrete schemas, modern reserved metadata coexistence, custom metadata
  projection, output parity, tool ordering, and hosted-versus-stdio resource exposure

## 2. Dual-Era Hosted HTTP Adapter

- [ ] 2.1 Refactor the hosted request boundary to enforce the existing byte limit by buffering once and rebuilding a
  Web Standard `Request` without using the v1 JSON-RPC schema or `Request.clone()`
- [ ] 2.2 Compose the shared application factory with `createMcpHandler` in stateless legacy and direct JSON response
  modes, preserving POST routing and the existing GET and DELETE rejection behavior
- [ ] 2.3 Connect request-local availability telemetry and abort propagation to the v2 handler without retaining raw
  bodies, credentials, model values, or `_meta` across requests
- [ ] 2.4 Preserve authentication, Origin validation, timeout handling, response security headers, and the outer
  unexpected-exception boundary around both protocol eras
- [ ] 2.5 Add hosted tests for modern discovery and direct list/call requests, required routing headers, header/body
  mismatch `-32020`, unsupported-version `-32022`, complete results, server metadata, cache fields, and deterministic
  tool order
- [ ] 2.6 Add hosted regression tests for stateless legacy initialize/list/call behavior, direct JSON responses,
  one-message-per-POST batch rejection, request and metadata isolation, cancellation, telemetry, and unchanged auth
  controls

## 3. Dual-Era Stdio and Runtime Boundaries

- [ ] 3.1 Replace direct v1 stdio transport construction in the process adapter with `serveStdio` over the shared
  factory and keep legacy compatibility enabled for default and explicit stdio modes
- [ ] 3.2 Add stdio tests that cover legacy initialization, modern discovery with self-contained metadata, equivalent
  tool and resource behavior, and local fallback precedence
- [ ] 3.3 Update runtime and architecture tests to prove `main.ts` behavior is unchanged and the `serverless.ts`
  dependency graph still excludes stdio and process-only packages

## 4. Clients, Smoke Coverage, and Evaluation

- [ ] 4.1 Migrate repository-owned MCP clients and fixtures to the v2 client package, using modern HTTP requests where
  applicable and legacy lifecycle coverage where Codex compatibility is the behavior under test
- [ ] 4.2 Update the hosted smoke command to measure explicit modern discovery/list/call behavior and era-correct
  protocol failures while retaining sanitized availability reporting
- [ ] 4.3 Keep Codex and plugin smoke paths on legacy compatibility and add assertions that their tool names, metadata,
  and normalized model-context results remain unchanged
- [ ] 4.4 Configure evaluation discovery with automatic version negotiation and update preflight tests without
  changing the evaluation corpus or scoring contract
- [ ] 4.5 Add or update MCP conformance fixtures to cover modern headers and results, stateless legacy behavior, batch
  rejection, and consistent behavior across self-hosted Deno, Deno Deploy, and Cloudflare adapters

## 5. Documentation and Deployment Verification

- [ ] 5.1 Update `README.md` with the supported modern and legacy eras, one-message-per-POST constraint, modern header
  expectations, direct JSON behavior, and current Codex compatibility
- [ ] 5.2 Update `ARCHITECTURE.md` with the split SDK dependencies, shared application factory, dual-era HTTP and stdio
  adapters, request buffering boundary, and deferred MCP OAuth scope
- [ ] 5.3 Verify deployment manifests and dependency assertions preserve existing authentication configuration,
  entrypoints, endpoints, tool names, resource URIs, and Cloudflare operation without Node compatibility mode

## 6. Final Validation

- [ ] 6.1 Run `deno task fmt`, `deno task lint`, and `deno task check` and resolve all formatting, repository lint,
  type-safety, and cross-runtime import failures
- [ ] 6.2 Run `deno task test:unit` and `deno task coverage:unit`, covering every new modern and legacy success and
  failure branch at the 90 percent unit threshold
- [ ] 6.3 Run `deno task test:integration` and `deno task coverage:integration`, covering runtime, transport, bundle,
  isolation, and cancellation behavior at the 80 percent integration threshold
- [ ] 6.4 Run the supported hosted, Codex, and plugin smoke checks plus the MCP conformance suite against both protocol
  eras, and record any environment-dependent checks that cannot run locally
