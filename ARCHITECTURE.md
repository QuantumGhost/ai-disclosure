# Architecture

AI Disclosure combines a policy skill with a small current-model MCP server. The skill defines when and how an AI
contribution should be disclosed. The server reports explicit Codex model metadata so the skill can name a model
without relying on hard-coded defaults or inference.

The MCP application supports two long-term transports:

- local stdio for offline and local-only context providers; and
- stateless Streamable HTTP for Deno Deploy, Cloudflare Workers, and self-hosted Deno.

The repository exposes two public TypeScript runtime entrypoints organized by lifecycle:

- `main.ts` owns long-lived process startup and selects local stdio or self-hosted HTTP mode; and
- `serverless.ts` is loaded by Deno Deploy or Cloudflare Workers and imports only the hosted Web Standard graph.

All other implementation, adapter, and smoke-utility TypeScript files live under `src/`. Unit-test TypeScript files
remain colocated with their source packages under `src/`, while integration-test TypeScript files live under the
root `tests/` directory. Keeping this root inventory exact makes the supported startup contract visible without
treating internal modules as public entrypoints.

## Source package ownership

Source packages own distinct design knowledge and expose only the entry modules required by another package or a
root/tooling entrypoint. Production modules whose filenames begin with `_` are private to their package. Colocated
unit tests and a source-mirrored integration test may import the private modules of the single package they test;
cross-cutting tests use public package modules or the root runtime entrypoints.

| Package                     | Public entry modules                       | Responsibility                                                                                       |
| --------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `src/result/`               | `result.ts`                                | Portable constrained result aliases and diagnostic error-context construction                        |
| `src/model_context/`        | `model_context.ts`                         | Portable model-context states, schemas, normalization, and resolver contracts                        |
| `src/mcp/`                  | `server.ts`                                | Portable MCP tool/resource composition and request-metadata projection                               |
| `src/hosted/`               | `config.ts`, `deno.ts`, `cloudflare.ts`    | Hosted configuration failures, HTTP policy, and separate Deno and Cloudflare delivery graphs         |
| `src/process/`              | `main.ts`                                  | Deno process-mode selection, local context fallback, stdio, listener, signal, and lifecycle adapters |
| `src/deploy/`               | `deno_command.ts`, `cloudflare_command.ts` | Deployment command entrypoints and private argument builders                                         |
| `src/evaluation/`           | `model_context_tool_selection.ts`          | Deno-only autonomous model-context tool-selection evaluation and report generation                   |
| `src/smoke/`                | `hosted.ts`, `codex.ts`, `plugin.ts`       | Hosted, Codex, and Plugin smoke command entrypoints and private smoke support                        |
| `src/tooling/dependencies/` | `outdated.ts`                              | Opt-in registry freshness reporting for executable dependencies outside Deno import mappings         |
| `src/tooling/lint/`         | `plugin.ts`                                | Repository-local lint rules and fixtures                                                             |

Runtime dependencies flow from portable policy toward concrete adapters:

```text
model_context <- mcp <- hosted <- process
                     ^        ^
                     |        |
                 root entrypoints
```

`result` is a portable foundation package with no repository package dependency. Any package that defines or
consumes an expected failure may depend on its public entry module; this does not change the runtime dependency
direction above. Beyond this foundation, `model_context` has no repository package dependency; `mcp` may depend on
`model_context`; `hosted` may depend on `mcp` and `model_context`; and `process` may depend on all three
lower-level runtime packages. Deployment, evaluation, smoke, and lint tooling may consume public runtime
interfaces, but runtime packages never depend on tooling. The evaluation package may depend only on `mcp`,
`model_context`, and `result`; it is excluded from the `serverless.ts` dependency graph and every Cloudflare
bundle. A cross-package production import must target one of the public entry modules listed above.

## System boundaries

```mermaid
flowchart LR
	C[Codex MCP client] -->|tools/call metadata| A[Transport adapter]
	F[Authorized local file or environment] -->|stdio fallback only| R[ModelContext resolver]
	A --> S[Shared MCP application]
	S --> R
	R --> N[Normalized ModelContext]
	N --> S
	S -->|tool response| C
	S -->|local resource response| C
	K[ai-disclosure skill] -->|queries context| C
```

The skill and server have separate responsibilities. The server reports explicit context; the skill decides whether
and how that context appears in disclosure text.

## Plugin distribution boundary

The Codex Plugin is rooted at `plugins/`, not at the repository root. Its complete recursive file inventory is:

```text
plugins/.codex-plugin/plugin.json
plugins/.mcp.json
plugins/skills/ai-disclosure/SKILL.md
```

`.agents/plugins/marketplace.json` resolves the local Plugin source as `./plugins`. This physical boundary is a
security property: installing the Plugin cannot copy application source, ignored environment files, dependency
trees, coverage profiles, or other repository-local state into the Codex cache.

The Plugin composes two declarations but does not merge their responsibilities. The skill contains disclosure
policy and calls the `get_current_coding_agent_model` tool when available. The `.mcp.json` entry registers the
hosted `ai-disclosure` server at the operator-controlled custom domain. Skill discovery or activation has no
installation side effects; only an explicit user-initiated Plugin installation mutates Codex configuration and
cache state. Local stdio remains outside this boundary and requires separate manual registration.

## Transport-neutral application boundary

`src/model_context/model_context.ts` owns portable validation, normalization, states, and the request-oriented
`ModelContextResolver` contract. It returns `known`, `unknown`, or `unavailable` without guessing missing fields.
`src/mcp/_request_metadata.ts` projects Codex request metadata into that portable model.

`src/mcp/server.ts` owns the `ai-disclosure` server identity, `get_current_coding_agent_model` tool registration,
and response construction. It requires an explicit resolver and does not import stdio, HTTP, platform bindings, or
process lifecycle APIs. Resource registration is configurable because the local resource has a different context
contract from hosted tool calls.

Concrete transport modules compose this shared application:

- `src/process/_stdio.ts` calls `serveStdio` with the shared factory, local resolver, and resource enabled. The SDK
  selects modern or initialization-based serving for the connection.
- `src/hosted/_handler.ts` composes the shared factory with `createMcpHandler` using modern direct JSON responses
  and the SDK-native stateless legacy fallback. The handler creates a fresh application instance for each POST.

The repository imports the split `@modelcontextprotocol/server` and `@modelcontextprotocol/client` v2 packages.
Repository schemas use Zod 4 directly so tool input and output contracts satisfy the SDK's Standard Schema JSON
requirements without a schema adapter. Stdio imports remain confined to the process package and outside the
serverless dependency graph.

This boundary keeps tool names, normalization, structured output, and model-free fallbacks identical without
coupling application behavior to transport lifecycle.

## Context resolution

Codex supplies hosted context on `tools/call` at `params._meta["x-codex-turn-metadata"]`. The parser immediately
projects the object to `model` and optional `reasoning_effort`.

Hosted resolution is:

1. Codex request metadata; then
2. unavailable.

Hosted deployments never interpret their process environment as the caller's model context. Those environment
values describe the service, not the Codex turn.

Local stdio resolution is:

1. Codex request metadata when present;
2. an explicitly injected context file;
3. `CODEX_MODEL_CONTEXT_FILE`;
4. `CODEX_MODEL_CONTEXT`; and
5. `CODEX_MODEL` with optional `CODEX_REASONING_LEVEL`.

The Deno environment and filesystem providers that implement this local precedence live in
`src/process/_model_context.ts`; neither `model_context` nor `mcp` imports Deno filesystem, environment, listener,
signal, or process capabilities.

The local `context://coding-agent/model` resource remains available because local fallback providers do not require
per-turn request metadata. Hosted mode does not advertise that resource: current resource reads do not carry the
Codex turn metadata needed to attribute context to the caller.

## Stateless hosted request lifecycle

```mermaid
sequenceDiagram
	participant Client as MCP client
	participant Boundary as Hosted HTTP boundary
	participant App as Shared MCP application
	participant Resolver as Hosted resolver

	Client->>Boundary: POST /mcp + optional Bearer JWT
	Boundary->>Boundary: Validate origin and run authentication middleware
	Boundary->>Boundary: Enforce size and timeout bounds
	Boundary->>Boundary: Buffer bytes and apply two narrow endpoint policies
	Boundary->>App: Dispatch MCP request
	App->>Resolver: Resolve tools/call metadata
	Resolver-->>App: Normalized ModelContext
	App-->>Boundary: Era-correct SDK response
	Boundary-->>Client: Modern JSON or legacy SSE without MCP-Session-Id
	Boundary->>Boundary: Release request correlation and protocol state
```

GET and DELETE on `/mcp` return 405. The server does not create a session ID, sticky-routing requirement, or
cross-request protocol state. Modern requests are self-contained and receive direct JSON. The built-in stateless
legacy compatibility path may return a finite SSE response consumed by Codex. Initialize, initialized
notifications, tool discovery, and tool calls may reach different serverless instances.

The handler releases server and transport resources after every request. Client cancellation and the configured
deadline abort in-flight work. Self-hosted Deno also handles `SIGINT` and `SIGTERM` by aborting the listener and
awaiting its graceful completion.

## Security boundary

Security controls run before MCP dispatch in this order:

1. establish the request deadline and cancellation propagation;
2. normalize and validate `Origin` when one is present;
3. run the configured authentication middleware;
4. reject a declared or streamed body beyond the configured byte limit;
5. reject any top-level JSON array with `-32600` without executing an element; and
6. use the SDK classifier to reject a modern request missing `MCP-Protocol-Version` with `-32020`; and
7. rebuild the request and let the SDK parse, validate, and dispatch MCP.

These are the only two MCP-shaped policies in the HTTP boundary. The top-level-array policy applies to both eras;
the missing-version-header policy uses SDK classification and applies only to modern requests, leaving legacy
compatibility unaffected. The boundary does not validate individual JSON-RPC messages. The SDK owns every other
routing-header, version, method, name, era, envelope, dispatch, result-discriminator, cache-hint, and
server-identity semantic. JSON values outside the boundary classifier's schema proceed to the SDK's invalid-request
projection rather than becoming internal failures.

The default empty origin allowlist accepts non-browser clients that omit `Origin` and rejects all requests that
include it. Authentication controls access to the service but does not authenticate the model value inside request
metadata. `AUTH_MODE` is resolved only during composition: an exhaustive factory registry selects either none or
JWT middleware, and the core handler unconditionally wraps its POST delegate with the resulting common interface.
The core request path has no mode-specific branch.

None middleware delegates without reading `Authorization`. The production Plugin endpoint intentionally uses this
mode and is therefore public. The application retains origin, body-size, timeout, and privacy bounds, while the
proxied Cloudflare DNS boundary supplies network-level DDoS protection and optional bot controls. These controls do
not provide caller identity, consistent per-user quotas, or a guarantee against capacity abuse; publication
requires explicit operator acceptance of that residual risk. JWT middleware accepts only HS256, verifies the exact
configured issuer and a future expiration, then validates decoded claims at the external boundary. A `sub` claim is
neither required nor propagated. Credentials and claims never enter the MCP application or telemetry.

There is no application-level rate limiter. The previous fixed-window counter was local to one process or Worker
instance and therefore described a policy that serverless deployments could not consistently enforce. Replacement
rate limiting is deferred to a separate design that can choose identity, consistency, storage, and platform
ownership explicitly.

TLS belongs to the deployment boundary. Deno Deploy and Cloudflare Workers provide managed HTTPS. Self-hosted
deployments bind the native Deno listener behind Caddy, which terminates TLS and proxies to loopback. The health
and readiness routes bypass MCP authentication but expose only fixed status objects and never enter MCP dispatch.

## Metadata trust and privacy

The Codex turn metadata object is client-supplied, Codex-specific input rather than an MCP-standard identity
assertion. It may contain session, thread, sandbox, workspace, Git, or other unrelated fields. A syntactically
valid model value can be forged.

The server therefore uses model metadata only to prepare disclosure context. It must not influence authorization,
billing, entitlement, or any other security-sensitive decision. Only `model` and optional `reasoning_effort`
survive validation, and only for the duration of the request.

Application telemetry contains only:

- a bounded MCP method category;
- a normalized outcome;
- request latency; and
- normalized model-context availability when a tool call resolved context.

It excludes request bodies, authorization values, raw model names, full metadata, session and thread identifiers,
workspace paths, Git remotes, and commit hashes. Infrastructure access logs, traces, analytics, and error reporting
must apply the same exclusions and the shortest practical retention. The supplied Caddy deployment discards access
logs so reverse-proxy defaults do not widen the data boundary.

## Hosted configuration boundary

`src/hosted/config.ts` exposes the hosted configuration failure contract required by composition callers.
`src/hosted/_config.ts` is the only source of application-level hosted defaults and validation. It defines the
`none | jwt` authentication discriminant, conditional JWT settings, allowed origins, request size, request timeout,
and sanitized telemetry policy. JWT is the fail-closed default. JWT mode requires `JWT_ISSUER` and `JWT_SECRET`;
none mode omits those fields from the internal configuration even if stale strings remain in the environment.

Platform adapters only project native bindings into that schema:

- `src/hosted/deno.ts` reads named environment variables for Deno Deploy and self-hosted Deno.
- `src/hosted/cloudflare.ts` reads Cloudflare Worker bindings and constructs the native Worker handler.
- `src/hosted/_bindings.ts` enforces the shared string-binding contract before parsing.

Listener host and port, service restarts, container health checks, reverse proxy, TLS, and graceful shutdown are
deployment configuration, not `HostedRuntimeConfig`. This prevents a platform manifest from silently redefining
authentication or MCP behavior.

## Runtime adapters and packaging

`main.ts` delegates only to the public `src/process/main.ts` entry module. No argument and `stdio` delegate to the
private stdio adapter; `serve` delegates to the private self-hosted listener adapter, which owns explicit
`MCP_HOST`/`PORT` configuration and graceful `SIGINT` and `SIGTERM` shutdown. Unsupported or extra arguments fail
before any transport starts.

`serverless.ts` exports the native Cloudflare module Worker and starts managed `Deno.serve` only when executed as a
Deno main module. Its static dependency graph excludes `src/process/`, the process dispatcher, SDK stdio transport,
and Node-only process APIs, so Wrangler does not require `nodejs_compat`.

The supported self-hosted artifacts are:

- `Dockerfile`, which caches the shared Deno entry point, runs as an unprivileged user, and checks `/readyz`;
- `deploy/systemd/ai-disclosure-mcp.service`, which loads secrets from a protected environment file, restarts on
  failure, and uses SIGTERM shutdown; and
- `deploy/caddy/Caddyfile`, which terminates HTTPS, proxies to loopback, and discards access logs.

All three modes run the same hosted handler. Platform-specific files own only packaging, routing, secrets,
compatibility settings, and lifecycle integration.

## Operational endpoints

- `POST /mcp` is the only MCP endpoint.
- `GET /healthz` confirms that the process or Worker handler is alive.
- `GET /readyz` confirms that startup configuration was accepted and the request handler is ready.

Readiness has no external dependency probe because the application has no database, session store, or downstream
service. Authentication configuration is parsed before a Deno handler starts and on the first Cloudflare request
that creates the cached handler.

## Verification architecture

Shared unit and integration suites cover context parsing, transport-neutral server behavior, HTTP security, request
isolation, Deno and Cloudflare binding equivalence, stdio regressions, listener lifecycle, and deployment
manifests.

`src/evaluation/model_context_tool_selection.ts` is a Deno-only tooling entrypoint for autonomous tool-selection
evidence. Its package-private modules own the versioned prompt corpus, environment and argument isolation, MCP
discovery preflight, Codex JSONL parsing, operational failures, strict trial classification, and versioned reports.
Every trial starts a fresh ephemeral Codex session, ignores developer configuration and repository rules, uses a
read-only sandbox, and configures only the evaluation MCP server. The package is never imported by production
runtime packages, root runtime entrypoints, or the Cloudflare bundle.

Live selection evaluation is intentionally separate from deterministic verification. Unit tests cover the corpus,
configuration, argument construction, event parsing, classification, and metrics without launching model inference.
The explicit `eval:model-context-tool-selection` task performs discovery and sequential model trials only when a
contributor supplies a target endpoint and model matrix.

`src/smoke/hosted.ts` exercises a running endpoint through the v2 client pinned to MCP `2026-07-28`. It verifies
modern discovery and listing, status semantics, concurrent isolation, absent session headers, and cold-start,
discovery, and tool-call latency thresholds.

`src/smoke/codex.ts` launches a real Codex CLI client with an isolated `temp/codex` home, ephemeral configuration,
ignored user rules, and a read-only sandbox. A local proxy rewrites only test requests to produce known, unknown,
and unavailable metadata scenarios. The runner never reads or writes the developer's normal Codex home.

`src/smoke/plugin.ts` installs the repository Marketplace with a temporary Codex home, removes inherited MCP bearer
credentials, parses the actual `installedPath` reported by Codex, and validates the cached skill and hosted MCP
declaration. Codex CLI 0.146.0 is the validated Plugin and legacy hosted compatibility baseline.

Deployment definitions are regression-tested so Deno Deploy and Cloudflare select `serverless.ts`, Docker and
systemd invoke `main.ts serve`, Caddy retains the self-hosted route, and no manifest embeds secrets. A Wrangler
dry-run also inspects the generated bundle for accidental stdio or Node process dependencies.

## Rollback

Hosted mode stores no model context, session, or user data. A client can remove the Streamable HTTP server and
register `main.ts` as a local stdio MCP server without schema conversion, data export, or migration. Hosted
infrastructure can then be disabled independently after clients have moved back to stdio.
