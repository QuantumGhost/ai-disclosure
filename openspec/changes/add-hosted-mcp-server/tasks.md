## 1. Resolve Deployment and Distribution Inputs

- [ ] 1.1 Select whether Deno Deploy, Cloudflare Workers, or self-hosted Deno hosts the canonical
      production MCP URL, while recording deployment limits and support requirements for all three
      serving modes in `design.md`
- [ ] 1.2 Select the production authentication mechanism and define origin, request-size,
      execution-time, and rate-limit policies
- [ ] 1.3 Define the supported Codex Plugin configuration mechanism for selecting local stdio
      instead of the default hosted endpoint
- [ ] 1.4 Reconcile `add-codex-plugin-distribution` by revising or superseding its local-only
      assumptions while preserving non-conflicting skill packaging requirements

## 2. Establish the Transport-Neutral Application Boundary

- [ ] 2.1 Introduce a request-scoped model-context resolver interface that accepts MCP request
      metadata and injected fallback providers
- [ ] 2.2 Refactor MCP tool registration and response construction so they import no concrete stdio
      or HTTP transport implementation
- [ ] 2.3 Make resource registration configurable so local stdio retains the model-context resource
      while hosted mode exposes only the canonical tool
- [ ] 2.4 Move stdio transport construction and process lifecycle handling into a dedicated adapter
      while preserving the existing `main.ts` startup contract
- [ ] 2.5 Define a shared Zod-validated `HostedRuntimeConfig` with platform-independent field names,
      defaults, validation failures, and runtime semantics
- [ ] 2.6 Define shared capability interfaces for any injected rate-limit or telemetry service so
      application code never receives Deno Deploy, Cloudflare Workers, or self-hosted lifecycle
      objects
- [ ] 2.7 Add shared application-contract tests that run the same tool normalization and response
      assertions through both transport compositions

## 3. Add Codex Request Metadata Context

- [ ] 3.1 Add a Zod-validated parser for `_meta["x-codex-turn-metadata"]` that projects only `model`
      and optional `reasoning_effort`
- [ ] 3.2 Implement hosted source resolution as request metadata followed by unavailable, without
      reading deployment environment values as caller context
- [ ] 3.3 Implement local stdio source resolution as request metadata followed by the existing file,
      context JSON, and individual environment providers
- [ ] 3.4 Preserve known, unknown, and unavailable `ModelContext` output semantics and add a stable
      source identifier for Codex request metadata
- [ ] 3.5 Add tests for complete, missing-reasoning, missing, malformed, extra-field, and
      syntactically valid but unverified request metadata
- [ ] 3.6 Verify tests never retain session, thread, sandbox, workspace, Git, or other unrelated
      turn metadata after context projection

## 4. Implement Stateless Streamable HTTP

- [ ] 4.1 Add the Web Standard Streamable HTTP SDK import and a shared
      `Request -> Promise<Response>` hosted request handler
- [ ] 4.2 Create a fresh MCP server and transport for every POST with
      `sessionIdGenerator: undefined` and direct JSON responses enabled
- [ ] 4.3 Return `405 Method Not Allowed` for GET and DELETE on the stateless MCP endpoint
- [ ] 4.4 Handle initialize, initialized notifications, tools/list, and tools/call without shared
      mutable state or process affinity
- [ ] 4.5 Add a local development task for starting the Streamable HTTP endpoint without changing
      the existing stdio task
- [ ] 4.6 Add request cleanup and cancellation handling so closed HTTP requests release their server
      and transport instances

## 5. Add Hosted Security and Safe Observability

- [ ] 5.1 Add an authentication boundary that rejects unauthorized requests before MCP dispatch and
      remains independent of the selected production auth provider
- [ ] 5.2 Validate allowed `Origin` values and reject invalid origins with HTTP 403 before MCP
      dispatch
- [ ] 5.3 Enforce request-size, execution-time, origin, and telemetry policy from the shared
      `HostedRuntimeConfig` and expose a platform-neutral rate-limiter interface
- [ ] 5.4 Add structured operational telemetry limited to method, outcome, latency, and normalized
      availability categories
- [ ] 5.5 Add tests proving request bodies, raw model values, and complete Codex metadata are
      excluded from application logs and traces
- [ ] 5.6 Document infrastructure logging requirements so platform access logs do not retain MCP
      request bodies or sensitive authorization values

## 6. Verify Transport and Runtime Behavior

- [ ] 6.1 Add HTTP boundary tests for initialization, initialized notification acceptance, tool
      discovery, and direct JSON tool responses
- [ ] 6.2 Verify hosted responses never issue `MCP-Session-Id` and never require a standalone SSE
      stream
- [ ] 6.3 Add concurrent request tests that detect cross-request metadata or protocol-state leakage
- [ ] 6.4 Add negative tests for unauthenticated, invalid-origin, oversized, timed-out, malformed
      JSON, and unsupported MCP requests
- [ ] 6.5 Preserve stdio startup, tool, resource, file-provider, and environment-provider regression
      coverage as a long-term support gate
- [ ] 6.6 Verify hosted mode does not advertise the local-only model-context resource

## 7. Add Deployment and Codex Smoke Coverage

- [ ] 7.1 Add a native `Deno.serve` entry point shared unchanged by Deno Deploy and self-hosted Deno
      that delegates to the shared hosted request handler
- [ ] 7.2 Add Deno Deploy project, route, and secret-binding deployment configuration and map its
      native environment into the shared `HostedRuntimeConfig`
- [ ] 7.3 Add a native Cloudflare Workers module entry point using `fetch(request, env, ctx)` that
      delegates to the shared hosted request handler
- [ ] 7.4 Add Cloudflare Workers project, route, compatibility, and binding deployment configuration
      and map its native bindings into the shared `HostedRuntimeConfig`
- [ ] 7.5 Add supported self-hosted packaging and deployment configuration that invoke the shared
      Deno entry point, keep bind host and port outside `HostedRuntimeConfig`, and do not introduce
      alternative MCP application behavior
- [ ] 7.6 Document and test self-hosted process or container management, reverse proxy and TLS
      termination, secret provisioning, health and readiness integration, and graceful shutdown
- [ ] 7.7 Add adapter contract tests proving equivalent bindings produce identical runtime
      configuration, MCP, authentication, request-limit, context, telemetry, and error behavior
      across all three serving modes without Node.js compatibility APIs
- [ ] 7.8 Add non-production deployment workflows that produce stable Deno Deploy and Cloudflare
      Workers endpoints plus a repeatable self-hosted test deployment for validation
- [ ] 7.9 Add isolated Codex smoke tests for all three hosted serving modes without modifying the
      developer's real Codex home
- [ ] 7.10 Verify known, unknown, unavailable, cold-start where applicable, graceful-restart, and
      concurrent-call behavior against all three serving modes from an actual Codex client
- [ ] 7.11 Record per-mode p50 and p95 initialize and tool-call latency and define acceptable
      deployment regression thresholds
- [ ] 7.12 Document rollback from any hosted serving mode to the supported local stdio transport
      without data migration

## 8. Update Plugin Distribution and Documentation

- [ ] 8.1 Configure the Codex Plugin's default MCP declaration to use the authenticated hosted
      Streamable HTTP endpoint
- [ ] 8.2 Provide and validate the documented plugin configuration path for selecting local stdio
- [ ] 8.3 Ensure the default plugin installation does not require local Deno while local stdio mode
      continues to declare and validate its Deno prerequisite
- [ ] 8.4 Add distribution tests covering default hosted registration, local stdio selection, skill
      discovery, upgrade, and removal
- [ ] 8.5 Update `README.md` with hosted-default installation, authentication, local stdio
      selection, verification, privacy, and troubleshooting guidance
- [ ] 8.6 Update `ARCHITECTURE.md` with the transport-neutral application boundary, request metadata
      flow, and both long-term transport targets
- [ ] 8.7 Document that request metadata is client-supplied, Codex-specific, unsuitable for security
      decisions, and may include fields beyond model and reasoning effort

## 9. Final Validation

- [ ] 9.1 Run `deno task fmt` and confirm TypeScript, JSON, and Markdown formatting
- [ ] 9.2 Run `deno task check` and resolve all type-check failures for stdio, the shared Deno
      Deploy/self-hosted `Deno.serve` entry point, and the Cloudflare Workers entry point
- [ ] 9.3 Run `deno task test` and confirm shared, stdio, HTTP, security, both runtime adapters, all
      three hosted serving modes, and distribution coverage
- [ ] 9.4 Run the isolated local stdio, Deno Deploy, Cloudflare Workers, and self-hosted Deno Codex
      smoke tests
- [ ] 9.5 Run `openspec validate add-hosted-mcp-server --type change --strict` and resolve all
      artifact errors
