## MODIFIED Requirements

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
JWT mode the selected middleware MUST authenticate MCP traffic with a bearer JWT signed using HS256 and the configured
`JWT_SECRET`, require an `iss` claim exactly equal to `JWT_ISSUER`, require a numeric `exp` claim
whose expiration is in the future, and reject every other JWT algorithm and every malformed,
unverifiable, or expired token. In none mode the selected middleware MUST perform no bearer
credential validation and MUST NOT require, parse, or reject an `Authorization` header. In both
modes it MUST validate the
`Origin` header when present, enforce transport security, and apply bounded request size and
execution time. It MUST NOT require or consume the JWT `sub` claim for authentication,
authorization, or request limiting.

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

## ADDED Requirements

### Requirement: Hosted authentication is replaceable middleware

The system MUST define one authentication middleware interface that wraps the hosted MCP POST
handler. The core request handler MUST invoke the same middleware contract in every authentication
mode and MUST NOT contain `AUTH_MODE`, JWT-configuration, or mode-specific conditional branches.
The shared composition root MUST select a middleware factory from an exhaustive registry keyed by
the validated authentication mode and MUST compose the selected middleware once when constructing
the request handler.

#### Scenario: None middleware is selected

- **WHEN** the validated configuration has `AUTH_MODE=none`
- **THEN** the composition root installs the none middleware, which delegates to the wrapped handler
  without inspecting the authorization header

#### Scenario: JWT middleware is selected

- **WHEN** the validated configuration uses JWT mode
- **THEN** the composition root installs the JWT middleware, which validates the request and either
  delegates to the wrapped handler or returns the generic unauthorized result

#### Scenario: Core handler processes authenticated pipeline

- **WHEN** the hosted handler processes an MCP POST in any supported authentication mode
- **THEN** it invokes the injected middleware interface without branching on the configured mode or
  reading JWT-specific configuration

#### Scenario: Supported modes and factories remain exhaustive

- **WHEN** the authentication mode type or middleware registry is checked
- **THEN** every supported mode has exactly one compatible middleware factory and a missing factory
  is a type-checking failure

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
