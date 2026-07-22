## ADDED Requirements

### Requirement: Hosted endpoint uses stateless Streamable HTTP

The system SHALL provide a Streamable HTTP MCP endpoint that processes each HTTP request without
server-side session state, sticky routing, or a persistent server process.

#### Scenario: Client initializes a stateless connection

- **WHEN** a client sends a valid MCP initialize request to the hosted endpoint
- **THEN** the system returns a valid initialize result without an `MCP-Session-Id` response header

#### Scenario: Client invokes a tool

- **WHEN** an initialized client sends a valid `tools/call` request
- **THEN** the system returns the tool result as a direct JSON HTTP response and terminates the HTTP
  response after the JSON-RPC result

#### Scenario: Client requests a standalone SSE stream

- **WHEN** a client sends GET to the hosted MCP endpoint
- **THEN** the system returns `405 Method Not Allowed` and does not create an SSE stream

#### Scenario: Client attempts session deletion

- **WHEN** a client sends DELETE to the hosted MCP endpoint
- **THEN** the system returns `405 Method Not Allowed` because the hosted endpoint does not create
  server sessions

### Requirement: Hosted requests remain isolated

The hosted MCP adapter MUST create request-scoped protocol state and MUST NOT depend on mutable
in-memory state created by an earlier HTTP request.

#### Scenario: Lifecycle messages reach different instances

- **WHEN** initialize, initialized, tools/list, and tools/call messages are handled by different
  serverless instances
- **THEN** each message is processed successfully using only the request and static server
  configuration

#### Scenario: Concurrent callers invoke the tool

- **WHEN** multiple callers invoke the model-context tool concurrently
- **THEN** each response contains only context derived from its own request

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
and self-hosted Deno.

#### Scenario: Platforms receive equivalent configuration values

- **WHEN** Deno Deploy environment variables, Cloudflare Workers bindings, and self-hosted Deno
  environment values contain equivalent application configuration values
- **THEN** all three serving modes produce the same typed hosted runtime configuration and
  application behavior

#### Scenario: Required configuration is invalid

- **WHEN** any serving mode provides a missing or invalid required application configuration value
- **THEN** the shared configuration parser rejects startup or request handling with the same
  fail-closed validation outcome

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

#### Scenario: Platform service is injected

- **WHEN** a platform-specific rate-limit or telemetry service is used
- **THEN** the adapter supplies it through a shared capability interface without exposing the
  platform execution context to application logic

### Requirement: Hosted endpoint enforces security controls

The hosted deployment MUST authenticate MCP traffic, validate the `Origin` header when present,
enforce transport security, and apply bounded request size, execution time, and request rate before
executing MCP tools.

#### Scenario: Request is unauthenticated

- **WHEN** a request does not satisfy the configured authentication policy
- **THEN** the system rejects it before MCP request handling

#### Scenario: Request has an invalid origin

- **WHEN** an incoming request contains an `Origin` value outside the configured allowlist
- **THEN** the system returns HTTP 403 without executing an MCP method

#### Scenario: Request exceeds a configured bound

- **WHEN** a request exceeds its size, duration, or rate limit
- **THEN** the system terminates or rejects the request without retaining partial model-context data

#### Scenario: Self-hosted transport security is deployed

- **WHEN** the self-hosted serving mode is exposed through a supported direct TLS or reverse-proxy
  deployment
- **THEN** the deployment enforces HTTPS, protects secrets, preserves the shared authentication and
  origin policy, and exposes health and readiness checks without bypassing MCP security controls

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

### Requirement: Plugin defaults to hosted transport and preserves local stdio support

The Codex Plugin SHALL configure the hosted Streamable HTTP server as its default MCP transport and
SHALL provide a documented, supported way to use the local stdio transport instead.

#### Scenario: User installs the default plugin

- **WHEN** a user installs the Codex Plugin with its default configuration
- **THEN** Codex registers the hosted Streamable HTTP endpoint without requiring a local Deno server
  process

#### Scenario: User selects local stdio

- **WHEN** a user selects the documented local stdio mode
- **THEN** Codex starts the supported local Deno MCP server and uses local file or environment
  context providers

#### Scenario: Both transports are validated

- **WHEN** release verification runs
- **THEN** automated checks verify the shared tool contract through both the default hosted
  transport and the supported local stdio transport
