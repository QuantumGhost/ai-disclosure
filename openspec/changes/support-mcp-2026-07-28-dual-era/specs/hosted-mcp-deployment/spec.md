## MODIFIED Requirements

### Requirement: Hosted endpoint uses stateless Streamable HTTP

The system SHALL provide one Streamable HTTP MCP endpoint that supports MCP `2026-07-28` and supported
initialization-based legacy revisions. It SHALL process each POST without server-side session state, sticky routing,
or a persistent server process, and it SHALL accept exactly one JSON-RPC request or notification per POST.

#### Scenario: Modern client discovers the server

- **WHEN** a modern client sends a valid `server/discover` request with MCP `2026-07-28` routing headers and no
  prior initialization
- **THEN** the system returns the server discovery result without creating a protocol session

#### Scenario: Modern client invokes a tool

- **WHEN** a modern client sends a valid self-contained `tools/call` request with request-local `_meta`
- **THEN** the system executes the tool using that request metadata without requiring initialization

#### Scenario: Legacy client initializes a stateless connection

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

#### Scenario: Legacy lifecycle messages reach different instances

- **WHEN** legacy initialize, initialized, tools/list, and tools/call messages are handled by different serverless
  instances
- **THEN** each message is processed using stateless legacy compatibility without stored session state

#### Scenario: Concurrent callers provide different metadata

- **WHEN** multiple callers invoke the model-context tool concurrently with different request metadata
- **THEN** each response and availability measurement contains only context derived from its own request

#### Scenario: One request is cancelled

- **WHEN** one hosted request is cancelled while another request is executing
- **THEN** cancellation affects only the application and telemetry state associated with the cancelled request

## ADDED Requirements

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
