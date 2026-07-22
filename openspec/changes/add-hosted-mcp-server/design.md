## Context

The existing Deno MCP server exposes model context from files or environment variables over stdio.
That architecture assumes the MCP process runs inside the Codex environment. Current Codex builds
instead attach the effective model slug and optional reasoning effort to every custom MCP
`tools/call` request under `params._meta["x-codex-turn-metadata"]`.

MCP Streamable HTTP does not require a persistent physical connection. A server can omit
`MCP-Session-Id`, reject GET-based SSE streams, and return one JSON response for every POST. The
TypeScript MCP SDK already supports this mode through the Web Standard transport, including Deno and
edge runtimes. This makes model context request-scoped data and removes the need to forward the
user's local environment into a remote process.

The hosted trust boundary is different from stdio. The Codex metadata object can contain session,
thread, sandbox, workspace, and Git information in addition to the two fields this project needs. It
is also client-supplied data and is not cryptographic proof of the model identity.

The active `add-codex-plugin-distribution` change was designed before this Codex behavior was
available and assumes a bundled local server is required. Its distribution decisions must not be
implemented unchanged alongside this design.

## Goals / Non-Goals

**Goals:**

- Provide a hosted MCP endpoint that works on request-oriented Deno or Web Standard serverless
  runtimes.
- Provide native, first-class deployment support for Deno Deploy, Cloudflare Workers, and
  self-hosted Deno without routing any mode through a Node.js compatibility server.
- Define one validated hosted application configuration schema with identical semantics across all
  three serving modes.
- Read the effective Codex model and reasoning effort from each tool request without custom user
  headers.
- Preserve the current normalized `ModelContext` response and model-free fallback semantics.
- Keep local stdio and its file/environment providers as a long-term, first-class,
  privacy-preserving deployment target.
- Keep MCP registration, context normalization, and tool behavior independent of the selected
  transport.
- Make hosted Streamable HTTP the default transport configured by the Codex Plugin.
- Avoid server sessions, standalone SSE streams, sticky routing, and in-memory cross-request state.
- Define explicit authentication, origin validation, metadata minimization, and safe observability
  boundaries.

**Non-Goals:**

- Standardize model metadata across all MCP clients.
- Treat Codex request metadata as authenticated evidence for authorization, billing, or policy
  enforcement.
- Add sampling, elicitation, subscriptions, server-initiated notifications, resumable streams, or
  long-running MCP tasks.
- Persist conversation, session, workspace, or model-context data.
- Select the production hosting vendor, public hostname, or final authentication provider in the
  protocol implementation.
- Deprecate or remove the local stdio transport.

## Decisions

1. Use stateless Streamable HTTP with direct JSON responses.

   The hosted handler will use `WebStandardStreamableHTTPServerTransport` with
   `sessionIdGenerator: undefined` and `enableJsonResponse: true`. It will create a fresh MCP server
   and transport for each POST request. It will not return `MCP-Session-Id`, and GET and DELETE on
   the MCP endpoint will return `405 Method Not Allowed`.

   This matches the request-scoped nature of the tool and works with Codex's stateless HTTP client
   support. Stateful sessions or SSE would add routing, timeout, reconnection, and durable event
   storage requirements without adding value to this capability.

   The alternative is a stateful Streamable HTTP service with a session store and SSE support. That
   remains appropriate for future server-to-client features, but it is deliberately excluded until
   such a feature exists.

2. Define a transport-neutral application boundary.

   MCP tool registration, `ModelContext` normalization, source selection, and response construction
   will live in transport-neutral modules. These modules will accept request context and injected
   providers without importing `StdioServerTransport`, `WebStandardStreamableHTTPServerTransport`,
   HTTP framework types, or process lifecycle APIs.

   Concrete adapters will own transport lifecycle only. The stdio adapter will create the shared
   server and connect it to `StdioServerTransport`; the hosted adapter will create the same shared
   server contract and connect a fresh instance to the Web Standard Streamable HTTP transport for
   each request. Entry points such as `main.ts` and the hosted handler will compose these adapters
   rather than embedding transport logic in `src/server.ts` or `src/context.ts`.

   The context boundary will be represented by an injected resolver or provider chain whose inputs
   include request metadata and authorized local fallback sources. This prevents transport
   conditionals from spreading through tool response code and keeps both adapters subject to the
   same normalization tests.

   The hosted adapter will expose the model-context tool but not the model-context resource. Current
   Codex `resources/read` requests do not carry per-turn metadata, so advertising the resource
   remotely would produce a misleading or server-environment-derived result. The local stdio
   resource remains available.

3. Support Deno Deploy, Cloudflare Workers, and self-hosted Deno through native runtime adapters.

   The implementation will expose one shared Web Standard request handler whose core contract is
   equivalent to `Request -> Promise<Response>`. MCP parsing, authentication policy, context
   resolution, tool registration, response construction, and error mapping will remain inside shared
   modules.

   Deno Deploy and self-hosted Deno will use the same thin native entry point based on `Deno.serve`.
   Self-hosting will not introduce another MCP application or HTTP handler. Cloudflare Workers will
   use a thin native module-worker entry point based on the exported `fetch(request, env, ctx)`
   handler.

   Application runtime configuration and deployment configuration are separate layers:

   - A shared, Zod-validated `HostedRuntimeConfig` will define authentication inputs, allowed
     origins, request-size limits, request timeouts, telemetry policy, and other application-level
     settings. Its field names, defaults, validation failures, and runtime semantics will be
     identical across Deno Deploy, Cloudflare Workers, and self-hosted Deno.
   - Each platform adapter may only read its native environment or secret bindings and project them
     into the same plain configuration input consumed by the shared parser. Invalid or missing
     values will fail closed through the same shared validation path.
   - Platform-specific deployment configuration is limited to project metadata, routes,
     compatibility settings, binding declarations, secret provisioning, deployment commands, and
     process-listener concerns. Self-hosted listener host and port, process or container lifecycle,
     reverse proxy and TLS termination, health and readiness integration, and graceful shutdown are
     deployment concerns outside `HostedRuntimeConfig`. These deployment files and inputs must not
     define alternative application behavior.
   - If a platform service such as rate limiting or telemetry export is required, the adapter will
     inject an implementation of a shared capability interface. The application layer will not
     branch on Deno Deploy, Cloudflare Workers, or self-hosted Deno and will not receive platform
     execution-context objects.

   The platform adapters therefore translate hosting mechanics only; they do not own application
   configuration semantics or duplicate MCP behavior.

   Native support requires committed platform deployment configuration, documented deployment
   commands, mappings from native bindings to `HostedRuntimeConfig`, local preview instructions, and
   deployment smoke tests for all three serving modes. Self-hosted packaging and service examples
   will invoke the same Deno entry point used by Deno Deploy. The same runtime-configuration and
   transport conformance suites will run against the shared handler and every runtime adapter. No
   adapter will depend on Express, Node.js `http`, or a compatibility process that changes the
   request lifecycle.

   A single-platform deployment or an undocumented generic Web Standard handler would reduce
   maintenance, but it would leave platform-specific packaging, secrets, limits, and runtime
   compatibility unverified. All three serving modes are therefore part of the supported release
   contract, even if only one hosts the canonical production URL.

4. Make request metadata the first hosted context source.

   The tool callback will read its request handler context and extract only `model` and
   `reasoning_effort` from `_meta["x-codex-turn-metadata"]`. The extracted object will pass through
   the same Zod-backed normalization used by existing context inputs.

   Source resolution will be explicit per transport:

   - Hosted tool: request metadata, then unavailable.
   - Local stdio tool and resource: request metadata when present, then configured file, environment
     context JSON, and individual environment variables.

   The hosted path will not inspect deployment environment variables as Codex model context. Those
   variables describe the hosting process, not the calling user's turn.

   The alternative is to copy model information into an HTTP header. That requires per-user
   configuration, loses per-turn semantics, and duplicates data Codex already sends in the MCP
   request.

5. Treat the full Codex metadata object as sensitive, untrusted input.

   Validation will accept only the expected object shape and immediately project it to model and
   reasoning fields. Request bodies and full `_meta` objects will not be written to application
   logs, traces, analytics, or persistent storage. Metrics may record status categories such as
   known, unknown, unavailable, malformed, or missing, but not identifiers, workspace details, Git
   remotes, or raw model values.

   The server will report the metadata source in `ModelContext`, but it will not claim that the
   source proves the caller is Codex. Missing or malformed data will preserve the existing
   unavailable behavior rather than trigger inference.

6. Put HTTP security controls before MCP request handling.

   The deployment adapter will authenticate requests before passing them to the MCP transport,
   validate `Origin` when present, enforce HTTPS at the deployment boundary, apply request-size and
   execution-time limits, and support rate limiting. Authentication may be implemented by the
   hosting platform, an OAuth-aware gateway, or a bearer-token middleware; the MCP tool remains
   independent of the selected provider.

   Health checks may use a separate path, but all MCP traffic will use one canonical endpoint.

7. Test the protocol contract at the HTTP boundary.

   Tests will send initialize, initialized, tools/list, and tools/call requests through the hosted
   handler. They will verify direct JSON responses, absence of a session header, GET and DELETE 405
   behavior, concurrent request isolation, metadata normalization, sanitized logging, and auth and
   origin rejection. Existing stdio tests will continue to verify file and environment fallback.

8. Use hosted Streamable HTTP as the plugin default and support local stdio long term.

   The Codex Plugin's default MCP declaration will reference the hosted Streamable HTTP endpoint
   once its URL and auth flow are stable. This removes Deno and local process startup from the
   default plugin installation path.

   Local stdio is not a transitional fallback and will remain a supported deployment target for
   users who require local-only metadata handling, offline operation, custom development servers, or
   environments where hosted access is unavailable. Documentation and validation will cover both
   modes, while the plugin will provide an explicit supported way to select or configure the local
   adapter instead of relying on undocumented manual edits.

   The active local-only plugin change must therefore be revised, superseded, or archived before
   both changes are applied.

## Risks / Trade-offs

- [Codex-specific metadata is not part of the MCP standard] -> Keep missing metadata behavior
  explicit, preserve local providers, and test unknown clients without inferring values.
- [Codex may change the metadata key or field names] -> Isolate parsing behind one adapter and add
  fixtures for supported shapes and malformed payloads.
- [The full request contains metadata the service does not need] -> Authenticate the endpoint,
  extract only required fields, disable body logging, document the transmitted fields, and retain a
  local-only option.
- [Client-supplied model values can be forged] -> Use the values only for disclosure text and never
  for security-sensitive decisions.
- [Serverless cold starts add latency to initialization and tool calls] -> Keep startup dependency
  graph small, avoid state restoration, measure p50/p95 latency, and select a runtime with suitable
  cold-start behavior.
- [Deno Deploy, Cloudflare Workers, and self-hosted environments expose different bindings and
  deployment mechanics] -> Keep one shared `HostedRuntimeConfig`, restrict adapters to binding
  projection and capability injection, and test equivalent configuration behavior across all three
  serving modes.
- [Platform deployment files accidentally redefine application behavior] -> Keep application
  defaults and validation exclusively in shared code and test that equivalent bindings produce the
  same typed configuration and failures.
- [SDK or dependency behavior differs between Cloudflare Workers and Deno-based deployments] -> Pin
  dependencies, avoid Node.js compatibility APIs, and run build, preview, and deployment smoke tests
  for all three serving modes on every release.
- [Self-hosted process and edge security are operator-managed] -> Provide explicit listener, reverse
  proxy, TLS, secret, health, readiness, and graceful-shutdown guidance and verify the supported
  packaging in deployment tests.
- [Platform deployment definitions drift] -> Drive every adapter from the same handler and require
  identical protocol conformance fixtures and release checks.
- [A future MCP feature may need server sessions or streaming] -> Add stateful transport only when a
  concrete feature requires it; do not pre-build session infrastructure.
- [Two active OpenSpec changes describe conflicting distribution paths] -> Resolve the older
  local-only change before implementation, validate that the canonical plugin declaration defaults
  to hosted HTTP, and test the documented local stdio selection path.

## Migration Plan

1. Refactor server construction so tool registration can consume request-scoped metadata while the
   existing stdio entry point remains behaviorally unchanged.
2. Add the shared `HostedRuntimeConfig`, stateless Web Standard HTTP handler, and common
   configuration and protocol conformance tests.
3. Add the shared Deno-native adapter, Deno Deploy configuration, local preview flow, and remote
   smoke test.
4. Add self-hosted packaging and deployment configuration that reuse the Deno-native adapter,
   including listener, process or container, reverse proxy and TLS, secret, health, readiness, and
   graceful-shutdown guidance and tests.
5. Add the native Cloudflare Workers adapter, deployment configuration, local preview flow, and
   remote smoke test.
6. Deploy non-production endpoints with authentication, origin validation, request limits, and body
   logging disabled, then verify equivalent behavior across all three serving modes.
7. Run Codex smoke tests against the hosted endpoints and verify model, optional reasoning effort,
   missing metadata, concurrent calls, and cold starts where applicable.
8. Revise or supersede `add-codex-plugin-distribution` so the plugin defaults to the hosted URL and
   exposes a documented, supported local stdio selection path.
9. Update architecture, installation, privacy, operational, and rollback documentation before
   promoting the endpoint.

Rollback consists of removing the hosted MCP declaration and returning users to the existing local
stdio path. The service stores no user state, so rollback requires no data migration.

## Open Questions

- Which of Deno Deploy, Cloudflare Workers, or a self-hosted Deno deployment will host the canonical
  production MCP URL?
- Which self-hosted packaging and service-manager examples are part of the supported release
  contract?
- Will production authentication use MCP OAuth discovery, a managed gateway, or a bearer token
  sourced from user configuration?
- What plugin configuration mechanism will select local stdio without making it the default MCP
  declaration?
- What retention and access policy will govern infrastructure-level request logs outside the
  application process?
