## Context

The repository currently uses the monolithic MCP TypeScript SDK v1. Its shared MCP application is connected
directly to the v1 stdio and stateless Streamable HTTP transports, and the hosted boundary parses request bodies
with the v1 JSON-RPC schema before the transport sees them. That arrangement supports initialization-based MCP
revisions through `2025-11-25`, but it cannot implement MCP `2026-07-28`: modern clients discover the server
without initialization, send routing and protocol metadata on every request, and receive results with modern
discriminators, cache hints, and server metadata.

The migration cannot be a modern-only cutover. Codex CLI 0.146 still uses the legacy lifecycle, while hosted
clients may begin using `2026-07-28`. The same deployed endpoint and local stdio command therefore need to support
both eras without changing the model-context domain contract, authentication modes, or deployment topology.

The hosted path targets Deno Deploy, Cloudflare Workers, and self-hosted Deno through Web Standard interfaces. It
must remain stateless, return direct JSON responses for modern requests, provide the SDK-native stateless legacy
response consumed by Codex, bound request memory and execution time, isolate request metadata and telemetry, and
keep the serverless dependency graph free of process-only modules.

## Goals / Non-Goals

**Goals:**

- Adopt the official MCP TypeScript SDK v2 server and client packages and their modern protocol implementation.
- Serve MCP `2026-07-28` and initialization-based 2025 clients from the same application factory over hosted HTTP
  and stdio.
- Preserve stateless HTTP behavior, modern direct-JSON responses, Codex-compatible legacy responses, request
  isolation, authentication, Origin validation, size and timeout bounds, cancellation, and sanitized availability
  telemetry.
- Publish concrete input and output schemas for `get_current_coding_agent_model` and preserve its normalized
  response across protocol eras.
- Add era-specific protocol, smoke, conformance, runtime-bundle, and regression coverage.

**Non-Goals:**

- Implement MCP OAuth protected-resource discovery, audience validation, scope challenges, or replace the existing
  `none` and custom HS256 bearer modes.
- Add multi-round-trip responses, subscriptions, Tasks, progress or logging streams, or the experimental
  `x-mcp-header` extension.
- Tune cache lifetimes beyond the SDK's conservative defaults.
- Preserve hosted JSON-RPC batch requests as a supported endpoint contract.
- Change tool names, resource URIs, local fallback precedence, normalized model-context fields, or deployment
  entrypoints.

## Decisions

### Use the split official MCP v2 packages

Replace `@modelcontextprotocol/sdk` v1 with `@modelcontextprotocol/server` and
`@modelcontextprotocol/client` at the v2 release line. Migrate repository-owned schemas to Zod 4 because the v2
server requires Standard Schema JSON support that Zod 3 does not provide. Register those schemas directly with the
SDK and do not add a schema adapter.

This uses the maintained implementation of era negotiation, routing-header validation, discovery, result
envelopes, and compatibility behavior instead of reproducing protocol rules locally. The hosted boundary uses the
SDK's classifier only to identify modern requests for one required-header policy described below; the SDK owns all
other routing-header, version, method, name, and era semantics. A repository-local protocol adapter was rejected
because it would duplicate edge-case-heavy standards logic. A modern-only SDK configuration was rejected because
it would break the current Codex integration.

### Keep one transport-independent MCP application factory

`createModelContextServer` remains the composition point for tool and resource registration. Each transport asks
the factory for an application instance and supplies request- or connection-local protocol context. Tool handlers
read custom metadata from `ctx.mcpReq._meta` and cancellation from `ctx.mcpReq.signal`; they do not branch on the
transport or protocol era.

Creating separate modern and legacy application definitions was rejected because their schemas and domain
behavior would drift. Keeping a singleton server was rejected because hosted request state and metadata could
leak across concurrent or serverless requests.

### Delegate dual-era hosted protocol handling to `createMcpHandler`

Compose the shared factory with `createMcpHandler(factory, { legacy: "stateless", responseMode: "json" })`. The
SDK owns modern-versus-legacy detection, `server/discover`, standard routing-header validation, supported-version
errors, result discriminators, cache fields, and server identity metadata. The legacy stateless mode continues to
accept initialization-based clients without issuing or requiring an `MCP-Session-Id`.

JSON response mode applies to modern requests because the application does not emit progress, logging,
subscriptions, or other multi-round-trip output. The SDK's built-in stateless legacy fallback may return SSE; its
compatibility contract is successful consumption by Codex, not a direct-JSON response shape. A repository-owned
legacy transport branch solely to force JSON was rejected because it would duplicate SDK era selection and expand
the protocol boundary. A stateful compatibility session was rejected because it would require sticky routing or
shared session storage. A second endpoint per era was rejected because it would complicate deployment and client
configuration without providing an application-level benefit.

### Buffer the hosted request once before SDK parsing

The hosted boundary continues to authenticate and validate Origin before MCP execution, then reads the body into a
bounded byte buffer under the existing timeout and cancellation policy. It reconstructs a Web Standard `Request`
with the buffered body and delegates semantic parsing and protocol error projection to the v2 handler, except for
two explicitly authorized endpoint policies. First, it identifies a top-level JSON array and returns JSON-RPC
invalid request `-32600` before SDK dispatch, executing no batch element in either era. Second, it uses the SDK's
inbound classifier to identify a modern request and returns HTTP 400 with `-32020` when that request omits the
required `MCP-Protocol-Version` header. The second policy does not apply to an initialization-based legacy request.
The boundary does not validate individual JSON-RPC messages or implement any other routing-header, version,
method, or name semantics. The outer layer may inspect the bounded bytes opportunistically for sanitized
method-level telemetry, but telemetry parsing must never preempt or replace the SDK's era-specific response.

The current v1 `JSONRPCMessageSchema` pre-parser must be removed from the protocol path because it accepts batches
and cannot represent modern requests. Both pre-SDK checks remain narrower than a repository-owned JSON-RPC parser:
the batch check examines only the top-level JSON shape, while modern classification delegates to the SDK and is
used only for the missing-version-header policy. If the bounded body is syntactically valid JSON but is outside the
classifier's JSON-domain schema, classification is non-throwing and the value proceeds to the SDK for invalid-request
projection. Every other request outside those two policies, including legacy non-array requests, proceeds to the
SDK unchanged.
`Request.clone()` was rejected for size enforcement because stream teeing can buffer independently and weaken the
effective memory bound. Unbounded pass-through was rejected because it would regress the existing hosted resource
control.

### Preserve request-local telemetry and cancellation

Availability measurement remains attached to the single hosted request and the application instance created for
it. The hosted adapter assigns an internal correlation token after authentication and bounded buffering; the
handler factory uses it to locate a tracker that exists only until that response is fully materialized. The tracker
records only the existing sanitized availability outcome and does not retain raw `_meta`, request bodies,
credentials, or model values. Concurrent requests have independent trackers, and abort signals flow to
`ctx.mcpReq.signal`.

The adapter inspects the tracker again after the SDK response body has been fully materialized, so delayed legacy
SSE resolver failures cannot escape the outer exception boundary as an SDK error event. Native `Error` instances
retain their identity; non-Error rejections are normalized to one static `Error` before they are rethrown toward
the SDK and reported by the outer boundary.

An unkeyed global mutable tracker was rejected because overlapping requests could misattribute model availability.
The keyed tracker map uses collision-resistant request-local tokens and deletes every entry on success, expected
failure, cancellation, and exception. Parsing and retaining the entire request outside the SDK was rejected because
it would duplicate the protocol boundary and expand the sensitive-data lifetime.

### Use `serveStdio` with legacy compatibility enabled

Replace direct construction of the v1 `StdioServerTransport` with SDK v2 `serveStdio(factory)`. Keep its default
legacy support enabled so the existing no-argument and explicit `stdio` modes continue to work with Codex. The SDK
selects the era for the connected client while the shared application factory remains era-independent.

A separate CLI mode for each protocol era was rejected because it would force users to know client negotiation
details and would change the established entrypoint contract. Import the stdio server package only from the process
adapter so the Cloudflare/serverless graph remains portable.

### Publish concrete tool schemas and consume request-local metadata once

Register the model-context tool with `z.object({})` as its no-argument input and `ModelContextSchema` as its output
schema. The handler parses only `_meta["x-codex-turn-metadata"]` through the existing concrete schema, projects
`model` and optional `reasoning_effort`, and ignores both unrelated custom fields and modern
`io.modelcontextprotocol/*` metadata. Structured content and its text rendering remain identical in both eras.

Leaving `inputSchema` as a raw empty object was rejected because it does not provide the v2 SDK with a concrete
validator. Defining a second wire-only output model was rejected because it could diverge from the domain schema.

### Accept SDK cache defaults for the migration

Cacheable list results expose the modern cache fields generated by the SDK. The initial implementation keeps the
conservative effective defaults of `ttlMs: 0` and `cacheScope: "private"`, avoiding cross-request or shared-cache
assumptions until actual client behavior justifies a separate cache policy.

### Test modern and legacy paths through their supported adapters

Modern hosted tests call `createMcpHandler.fetch` with `2026-07-28` headers and request metadata. Legacy tests cover
initialization, initialized notifications, list, and call behavior through stateless HTTP and stdio. The SDK's
in-memory transport is used only where it accurately represents the legacy lifecycle; it is not treated as a
modern HTTP conformance harness. Evaluation discovery uses `versionNegotiation: { mode: "auto" }`, while real
Codex smoke paths continue to exercise legacy compatibility.

Tests also assert modern direct JSON responses, SDK-native stateless legacy responses consumable by Codex, batch
rejection, error codes, required result fields, deterministic tool order, request isolation, cancellation,
telemetry, and Deno and Cloudflare bundle boundaries. Repository fixtures cover MCP `2026-07-28`; applicable
official conformance scenarios cover the initialization-based revisions because the current official runner does
not yet publish `2026-07-28` server scenarios.

## Risks / Trade-offs

- [SDK v2 behavior or package exports change during the early v2 release line] -> Pin compatible v2 ranges, keep
  protocol behavior behind transport adapters, and cover both eras with integration and conformance tests.
- [Supporting two protocol eras increases the regression matrix] -> Share the application factory and domain
  assertions, then keep only negotiation and envelope assertions era-specific.
- [Buffering before SDK handling adds one bounded body copy] -> Reuse the existing maximum request size, reject
  before application execution, and avoid `Request.clone()` or a second unbounded parse.
- [The narrow classifier cannot classify every malformed modern request] -> Apply boundary errors only to
  top-level arrays and SDK-classified modern requests missing `MCP-Protocol-Version`; delegate every other
  client-visible protocol error to the SDK.
- [Legacy support delays removal of initialization semantics] -> Contain compatibility inside SDK configuration and
  tests so it can be removed later without changing the application factory.
- [Legacy HTTP responses differ from modern direct JSON] -> Treat Codex client interoperability as the legacy
  contract and keep response framing owned by the SDK's stateless compatibility mode.
- [Dropping batch support can break callers that relied on the old parser] -> Document one-message-per-POST and
  prove that the bounded-body policy returns `-32600` and rejects every batch without partial execution.
- [The existing custom JWT mode is not full MCP OAuth compliance] -> Preserve current security behavior for this
  migration and track standards-based authorization as a separate, explicitly scoped change.

## Migration Plan

1. Replace v1 imports and dependency mappings with the split v2 server and client packages and migrate
   repository-owned schemas to Zod 4 without a schema adapter.
2. Adapt the shared MCP factory to v2 context and concrete Zod 4 tool schemas without changing domain output.
3. Replace hosted transport construction with dual-era `createMcpHandler`, then refactor the outer body boundary and
   request-local telemetry around the SDK handler.
4. Replace direct stdio transport construction with `serveStdio` while keeping legacy compatibility enabled and the
   process-only import boundary intact.
5. Update hosted, stdio, smoke, evaluation, packaging, and deployment tests for explicit modern and legacy paths.
6. Update user and architecture documentation, then run formatting, lint, type checking, unit and integration
   suites, coverage gates, Cloudflare bundling, smoke checks, and MCP conformance checks.
7. Deploy without changing authentication configuration, endpoints, tool names, or resource URIs, and observe
   era-specific request outcomes and availability telemetry.

Rollback restores the previous application release and v1 dependency lock state. No persisted data or external
configuration migration is required. Clients using `2026-07-28` would lose service after rollback, so deployment
telemetry must distinguish modern traffic before rollback is chosen.

## Open Questions

None. Cache-policy tuning and standards-based MCP OAuth are intentionally deferred to separately scoped changes.
