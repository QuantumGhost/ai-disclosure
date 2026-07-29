# hosted-mcp-deployment Specification

## Purpose

Define the stateless hosted MCP transport, platform-neutral runtime contract, security and privacy
boundaries, deployment targets, and verification requirements.
## Requirements
### Requirement: Hosted endpoint uses stateless Streamable HTTP

The system SHALL provide one Streamable HTTP MCP endpoint that supports MCP `2026-07-28` and supported
initialization-based legacy revisions. It SHALL process each POST without server-side session state, sticky routing,
or a persistent server process, and it SHALL accept exactly one JSON-RPC request or notification per POST.

#### Scenario: Modern client discovers the server

- **WHEN** a modern client sends a valid `server/discover` request with MCP `2026-07-28` routing headers and no
  prior initialization
- **THEN** the system returns the server discovery result without creating a protocol session

#### Scenario: Client invokes a tool

- **WHEN** a modern client sends a valid self-contained `tools/call` request with request-local `_meta`
- **THEN** the system executes the tool using that request metadata without requiring initialization

#### Scenario: Client initializes a stateless connection

- **WHEN** a legacy client sends a valid MCP initialize request to the hosted endpoint
- **THEN** the system returns a valid initialize result without an `MCP-Session-Id` response header

#### Scenario: Modern client receives a direct JSON response

- **WHEN** a modern client sends a valid request that produces one result
- **THEN** the system returns the result as a direct JSON HTTP response and terminates the response after that result

#### Scenario: Codex consumes a legacy stateless response

- **WHEN** Codex sends a supported initialization-based request to the hosted endpoint
- **THEN** the SDK-native stateless legacy response is consumed successfully without server-side session state or
  an `MCP-Session-Id`

#### Scenario: Client requests a standalone SSE stream

- **WHEN** a client sends GET to the hosted MCP endpoint
- **THEN** the system returns `405 Method Not Allowed` and does not create an SSE stream

#### Scenario: Client attempts session deletion

- **WHEN** a client sends DELETE to the hosted MCP endpoint
- **THEN** the system returns `405 Method Not Allowed` because the hosted endpoint does not create server sessions

#### Scenario: Client sends a JSON-RPC batch

- **WHEN** a client sends an array of JSON-RPC requests or notifications in one POST
- **THEN** the bounded-body HTTP boundary returns JSON-RPC invalid-request code `-32600` without SDK dispatch or
  execution of any element, regardless of protocol era

### Requirement: Hosted requests remain isolated

The hosted MCP adapter MUST create request-scoped application, protocol, cancellation, and telemetry state and MUST
NOT depend on mutable in-memory state created by an earlier HTTP request.

#### Scenario: Modern requests reach different instances

- **WHEN** modern discovery, list, and call requests are handled by different serverless instances
- **THEN** each request is processed successfully using only its headers, body, request metadata, and static server
  configuration

#### Scenario: Lifecycle messages reach different instances

- **WHEN** legacy initialize, initialized, tools/list, and tools/call messages are handled by different serverless
  instances
- **THEN** each message is processed using stateless legacy compatibility without stored session state

#### Scenario: Concurrent callers invoke the tool

- **WHEN** multiple callers invoke the model-context tool concurrently with different request metadata
- **THEN** each response and availability measurement contains only context derived from its own request

#### Scenario: One request is cancelled

- **WHEN** one hosted request is cancelled while another request is executing
- **THEN** cancellation affects only the application and telemetry state associated with the cancelled request

### Requirement: Transport adapters share one application contract

The system MUST keep MCP registration, model-context normalization, source selection, and tool
response construction independent of stdio and Streamable HTTP transport lifecycle code.

#### Scenario: Stdio adapter starts the server

- **WHEN** the local stdio entry point starts
- **THEN** it composes the shared MCP application with the stdio transport without requiring changes
  to context normalization or the tool response contract

#### Scenario: Hosted adapter handles a request

- **WHEN** the Streamable HTTP entry point handles a request
- **THEN** it composes the same MCP application contract with request-scoped HTTP transport state

#### Scenario: Shared tool behavior changes

- **WHEN** model-context normalization or tool response behavior is updated
- **THEN** the change is implemented once and is covered by shared tests for both transport adapters

### Requirement: Hosted runtime uses Web Standard interfaces

The system SHALL expose the hosted adapter through Web Standard `Request` and `Response` interfaces
and SHALL provide native deployment support for Deno Deploy, Cloudflare Workers, and self-hosted
Deno without requiring a Node.js application framework or compatibility HTTP server.

#### Scenario: Deno Deploy invokes the handler

- **WHEN** the MCP endpoint is deployed to Deno Deploy
- **THEN** a native `Deno.serve` entry point delegates to the shared Web Standard handler and
  returns the MCP response without process affinity

#### Scenario: Self-hosted Deno invokes the handler

- **WHEN** the MCP endpoint is run in the supported self-hosted Deno deployment mode
- **THEN** the same native `Deno.serve` entry point used for Deno Deploy delegates to the shared Web
  Standard handler without introducing another MCP application or HTTP handler

#### Scenario: Cloudflare Workers invokes the handler

- **WHEN** the MCP endpoint is deployed to Cloudflare Workers
- **THEN** a native module-worker `fetch` entry point delegates to the shared Web Standard handler
  and returns the MCP response without Node.js compatibility APIs

#### Scenario: Serving modes expose equivalent behavior

- **WHEN** the same MCP request is handled through Deno Deploy, Cloudflare Workers, and self-hosted
  Deno
- **THEN** all three serving modes expose the same authentication, protocol, model-context, and
  error response contract

#### Scenario: Hosted process has unrelated environment variables

- **WHEN** the hosted runtime environment contains model-like environment variables but the MCP tool
  request contains no supported model metadata
- **THEN** the hosted tool reports context as unavailable rather than attributing server environment
  data to the caller

### Requirement: Hosted application configuration is platform-neutral

The system MUST define one validated hosted application configuration contract whose fields,
defaults, validation rules, and runtime semantics are identical on Deno Deploy, Cloudflare Workers,
and self-hosted Deno. The authentication portion of that contract MUST accept `AUTH_MODE` values
`none` and `jwt`, MUST default to `jwt` when `AUTH_MODE` is absent, and MUST reject every other
value. In JWT mode it MUST require `JWT_ISSUER` and `JWT_SECRET`, MUST reject a `JWT_ISSUER` that is
empty or contains surrounding whitespace, and MUST reject a `JWT_SECRET` that contains surrounding
whitespace or encodes to fewer than 32 bytes. In none mode it MUST NOT require or validate
`JWT_ISSUER` or `JWT_SECRET`, and those fields MUST NOT enter the typed runtime configuration.
`MCP_AUTH_TOKEN` MUST NOT be accepted as server authentication configuration. The hosted
configuration MUST NOT expose or consume `MCP_RATE_LIMIT_REQUESTS` or
`MCP_RATE_LIMIT_WINDOW_MS` as application settings.

#### Scenario: Platforms receive equivalent configuration values

- **WHEN** Deno Deploy environment variables, Cloudflare Workers bindings, and self-hosted Deno
  environment values contain equivalent application configuration values, including the same
  authentication mode and any conditionally required JWT settings
- **THEN** all three serving modes produce the same typed hosted runtime configuration and
  application behavior

#### Scenario: Authentication mode defaults to JWT

- **WHEN** a serving mode omits `AUTH_MODE`
- **THEN** the shared configuration parser uses JWT mode and applies every JWT configuration and
  request-validation requirement

#### Scenario: Default JWT configuration is missing

- **WHEN** a serving mode omits `AUTH_MODE` and omits `JWT_ISSUER` or `JWT_SECRET`
- **THEN** the shared configuration parser rejects startup or request handling with the same
  fail-closed validation outcome

#### Scenario: Explicit JWT configuration is missing or invalid

- **WHEN** a serving mode sets `AUTH_MODE=jwt` and omits either JWT setting, provides a blank or
  surrounding-whitespace `JWT_ISSUER`, or provides a surrounding-whitespace or shorter-than-32-byte
  `JWT_SECRET`
- **THEN** the shared configuration parser rejects startup or request handling before serving an
  authenticated MCP request

#### Scenario: None mode omits JWT configuration

- **WHEN** a serving mode sets `AUTH_MODE=none` and omits `JWT_ISSUER` and `JWT_SECRET`
- **THEN** the shared configuration parser produces a valid none-mode configuration without JWT
  fields

#### Scenario: None mode has stale JWT strings

- **WHEN** a serving mode sets `AUTH_MODE=none` and also provides string values for `JWT_ISSUER` or
  `JWT_SECRET` that would be invalid in JWT mode
- **THEN** the shared configuration parser ignores those JWT values and produces a valid none-mode
  configuration without JWT fields

#### Scenario: Authentication mode is invalid

- **WHEN** a serving mode provides an `AUTH_MODE` value other than `none` or `jwt`
- **THEN** the shared configuration parser rejects startup or request handling without falling back
  to unauthenticated operation

#### Scenario: Only legacy static-token configuration is present

- **WHEN** a serving mode provides `MCP_AUTH_TOKEN` without `AUTH_MODE=none` or valid default JWT
  configuration
- **THEN** the shared configuration parser rejects startup or request handling rather than enabling
  legacy static-token authentication

#### Scenario: Platform deployment files are different

- **WHEN** Deno Deploy, Cloudflare Workers, and self-hosted Deno require different project, route,
  binding, secret, listener, process, container, or deployment declarations
- **THEN** those differences remain in platform deployment files and do not change MCP,
  authentication, request-limit, context, telemetry, or error semantics

#### Scenario: Self-hosted listener and lifecycle are configured

- **WHEN** an operator configures the self-hosted bind host or port, process or container lifecycle,
  health or readiness integration, or graceful shutdown
- **THEN** those deployment settings remain outside `HostedRuntimeConfig` and do not change the
  shared MCP application behavior

#### Scenario: Platform telemetry service is injected

- **WHEN** a platform-specific telemetry service is used
- **THEN** the adapter supplies it through a shared capability interface without exposing the
  platform execution context to application logic

### Requirement: Hosted endpoint enforces security controls

The hosted deployment MUST invoke the configured authentication middleware before MCP dispatch. In
JWT mode the selected middleware MUST authenticate MCP traffic with a bearer JWT signed using HS256
and the configured `JWT_SECRET`, require an `iss` claim exactly equal to `JWT_ISSUER`, require a
numeric `exp` claim whose expiration is in the future, and reject every other JWT algorithm and every
malformed, unverifiable, or expired token. In none mode the selected middleware MUST perform no
bearer credential validation and MUST NOT require, parse, or reject an `Authorization` header. In
both modes it MUST validate the `Origin` header when present, enforce transport security, and apply
bounded request size and execution time. It MUST NOT require or consume the JWT `sub` claim for
authentication, authorization, or request limiting.

#### Scenario: Authorization is missing or malformed

- **WHEN** JWT mode receives an MCP request that omits the bearer authorization header or supplies a
  malformed compact JWT
- **THEN** the system returns HTTP 401 with a generic bearer authentication challenge before MCP
  request handling

#### Scenario: JWT algorithm is not HS256

- **WHEN** JWT mode receives a bearer JWT that declares `none`, an asymmetric algorithm, or any
  algorithm other than HS256
- **THEN** the system returns the same generic HTTP 401 response without executing an MCP method

#### Scenario: JWT signature is invalid

- **WHEN** JWT mode receives a bearer JWT that cannot be verified with the configured `JWT_SECRET`
- **THEN** the system returns the same generic HTTP 401 response without revealing signature details

#### Scenario: JWT issuer does not match

- **WHEN** JWT mode receives a correctly signed bearer JWT with a missing or non-matching `iss`
  claim
- **THEN** the system returns the same generic HTTP 401 response before MCP request handling

#### Scenario: JWT expiration is invalid

- **WHEN** JWT mode receives a correctly signed bearer JWT with a missing, non-numeric, or expired
  `exp` claim
- **THEN** the system returns the same generic HTTP 401 response before MCP request handling

#### Scenario: JWT without a subject is valid

- **WHEN** JWT mode receives a bearer JWT with a valid HS256 signature, the configured issuer, and a
  future expiration but no `sub`
- **THEN** the system authenticates the request without deriving an application identity from JWT
  claims

#### Scenario: JWT contains an unused subject

- **WHEN** JWT mode receives an otherwise valid bearer JWT containing a `sub` or other additional
  claims
- **THEN** the system authenticates the request but does not use those claims for request limiting,
  MCP model attribution, authorization, or telemetry

#### Scenario: None mode receives no credential

- **WHEN** none mode receives an MCP request without an `Authorization` header
- **THEN** the system skips authentication and continues to the remaining request controls

#### Scenario: None mode receives an invalid credential

- **WHEN** none mode receives an MCP request with a malformed, expired, incorrectly signed, or
  otherwise invalid bearer value
- **THEN** the system ignores the credential and continues to the remaining request controls without
  returning an authentication error

#### Scenario: Request has an invalid origin

- **WHEN** an incoming request contains an `Origin` value outside the configured allowlist
- **THEN** the system returns HTTP 403 without executing an MCP method

#### Scenario: Request exceeds a configured bound

- **WHEN** a request exceeds its configured size or duration bound
- **THEN** the system terminates or rejects the request without retaining partial model-context data

#### Scenario: Self-hosted transport security is deployed

- **WHEN** the self-hosted serving mode is exposed through a supported direct TLS or reverse-proxy
  deployment
- **THEN** the deployment enforces HTTPS, protects any configured JWT secrets and bearer
  credentials, preserves the selected authentication mode and origin policy, and exposes health and
  readiness checks without bypassing the controls applicable to MCP requests

### Requirement: Hosted authentication is replaceable middleware

The system MUST define one authentication middleware interface that wraps the hosted MCP POST
handler and returns a typed authentication result. Expected authentication rejection MUST be
represented by the middleware result and MUST NOT be thrown. The core request handler MUST invoke
the same middleware contract in every authentication mode and MUST NOT contain `AUTH_MODE`,
JWT-configuration, or mode-specific conditional branches. The shared composition root MUST select
a middleware factory from an exhaustive registry keyed by the validated authentication mode and
MUST compose the selected middleware once when constructing the request handler. Unknown
verification, dependency, or programming failures MUST remain exceptional and reach the hosted
outer exception boundary.

#### Scenario: None middleware is selected

- **WHEN** the validated configuration has `AUTH_MODE=none`
- **THEN** the composition root installs the none middleware, which returns the wrapped successful
  path without inspecting the authorization header

#### Scenario: JWT middleware is selected

- **WHEN** the validated configuration uses JWT mode
- **THEN** the composition root installs the JWT middleware, which validates the request and either
  delegates to the wrapped handler or returns the generic typed authentication-required failure

#### Scenario: Core handler processes authenticated pipeline

- **WHEN** the hosted handler processes an MCP POST in any supported authentication mode
- **THEN** it invokes the injected middleware interface, exhaustively maps an
  authentication-required result to the generic HTTP 401 response, and does not branch on the
  configured mode or read JWT-specific configuration

#### Scenario: Supported modes and factories remain exhaustive

- **WHEN** the authentication mode type or middleware registry is checked
- **THEN** every supported mode has exactly one compatible middleware factory and a missing factory
  is a type-checking failure

#### Scenario: Authentication dependency fails unexpectedly

- **WHEN** JWT middleware receives an exception that is not a documented credential or claim
  rejection
- **THEN** it preserves the exception for the hosted outer boundary instead of returning
  authentication-required, and the client receives the sanitized internal-error response

### Requirement: Hosted application omits in-process rate limiting

The hosted application MUST NOT maintain request-rate counters, expose an injectable rate-limiter
capability, generate HTTP 429 responses based on application request counts, or vary request handling
based on `MCP_RATE_LIMIT_REQUESTS` or `MCP_RATE_LIMIT_WINDOW_MS`. Replacement rate limiting MUST be
specified separately before application-level quota state or identity semantics are reintroduced.

#### Scenario: Valid requests are repeated

- **WHEN** a client sends repeated requests that independently satisfy the configured authentication
  mode, origin, request-size, and execution-time requirements
- **THEN** the hosted application does not reject them with an application-generated rate-limit
  decision

#### Scenario: Legacy rate-limit bindings remain during rollout

- **WHEN** a platform environment still contains `MCP_RATE_LIMIT_REQUESTS` or
  `MCP_RATE_LIMIT_WINDOW_MS`
- **THEN** those values do not enter `HostedRuntimeConfig` and do not change hosted request behavior

### Requirement: Hosted observability excludes sensitive metadata

The hosted system MUST NOT log, trace, or persist complete MCP request bodies or complete Codex turn
metadata objects.

#### Scenario: Tool call is observed

- **WHEN** the hosted endpoint records operational telemetry for a tool call
- **THEN** telemetry may include method, outcome, latency, and normalized availability status but
  excludes session IDs, thread IDs, workspace paths, Git remotes, commit hashes, and raw metadata

#### Scenario: Metadata validation fails

- **WHEN** Codex turn metadata is malformed or unsupported
- **THEN** the system records only a sanitized validation category and returns an unavailable model
  context result

### Requirement: Hosted protocol behavior is automatically verified

The project SHALL provide automated tests for the hosted transport contract and a deployment smoke
test that does not modify a developer's real Codex configuration.

#### Scenario: Transport contract tests run

- **WHEN** the hosted transport test suite executes
- **THEN** it verifies initialization, initialized notification handling, tool discovery, direct
  JSON tool responses, absent session headers, GET and DELETE rejection, and concurrent request
  isolation

#### Scenario: Codex smoke test runs

- **WHEN** a maintainer runs the hosted Codex smoke test with isolated configuration
- **THEN** Codex connects through Streamable HTTP and receives the expected known, unknown, and
  unavailable model-context results

#### Scenario: Platform deployment tests run

- **WHEN** release verification runs for Deno Deploy, Cloudflare Workers, and self-hosted Deno
- **THEN** all three serving modes pass their applicable build, local preview, protocol conformance,
  packaging or deployment, and Codex smoke checks

### Requirement: Modern hosted requests use MCP 2026-07-28 protocol semantics

The hosted endpoint MUST use SDK classification to reject a modern request that omits `MCP-Protocol-Version`
before dispatch. This header policy MUST NOT apply to initialization-based legacy requests. The endpoint MUST
delegate all other modern MCP routing validation, protocol-version negotiation, discovery, result projection,
cache metadata, and protocol errors to the MCP SDK. Modern requests MUST provide `MCP-Protocol-Version`,
`Mcp-Method`, and, for named operations, `Mcp-Name` headers that agree with the request body.

#### Scenario: Modern routing headers match the request

- **WHEN** a modern request supplies supported protocol and routing headers that agree with its JSON-RPC method and
  applicable name
- **THEN** the endpoint dispatches the request to the selected MCP operation

#### Scenario: Modern protocol-version header is missing

- **WHEN** the SDK classifies a request as modern and the request omits `MCP-Protocol-Version`
- **THEN** the hosted boundary returns HTTP 400 with MCP error code `-32020` and does not execute the operation

#### Scenario: Other modern routing headers are missing or inconsistent

- **WHEN** a modern request omits another required routing header or a routing header conflicts with the JSON-RPC
  body
- **THEN** the SDK returns HTTP 400 with MCP error code `-32020` and does not execute the operation

#### Scenario: Legacy request omits the modern protocol-version header

- **WHEN** the SDK classifies a request as initialization-based legacy and the request omits
  `MCP-Protocol-Version`
- **THEN** the hosted boundary delegates the request to the SDK's stateless legacy compatibility path

#### Scenario: Modern protocol version is unsupported

- **WHEN** a request declares an unsupported value in `MCP-Protocol-Version`
- **THEN** the endpoint returns HTTP 400 with MCP error code `-32022` and identifies the supported protocol versions

#### Scenario: Modern operation succeeds

- **WHEN** a modern discovery, list, read, or call operation succeeds
- **THEN** its result contains `resultType: "complete"` and SDK-provided server identity metadata

#### Scenario: Modern client lists cacheable capabilities

- **WHEN** a modern client successfully requests a cacheable tool or resource list
- **THEN** the result contains valid `ttlMs` and `cacheScope` fields and uses conservative private no-retention
  semantics unless a later cache policy explicitly changes them

#### Scenario: Modern client lists tools repeatedly

- **WHEN** equivalent modern clients request `tools/list` across independent hosted requests
- **THEN** each successful response presents tools in the same deterministic order
