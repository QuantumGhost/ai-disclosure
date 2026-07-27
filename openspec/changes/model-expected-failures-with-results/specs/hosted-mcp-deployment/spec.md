## MODIFIED Requirements

### Requirement: Hosted authentication is replaceable middleware

The system MUST define one authentication middleware interface that wraps the hosted MCP POST handler and returns a
typed authentication result. Expected authentication rejection MUST be represented by the middleware result and
MUST NOT be thrown. The core request handler MUST invoke the same middleware contract in every authentication mode
and MUST NOT contain `AUTH_MODE`, JWT-configuration, or mode-specific conditional branches. The shared composition
root MUST select a middleware factory from an exhaustive registry keyed by the validated authentication mode and
MUST compose the selected middleware once when constructing the request handler. Unknown verification, dependency,
or programming failures MUST remain exceptional and reach the hosted outer exception boundary.

#### Scenario: None middleware is selected

- **WHEN** the validated configuration has `AUTH_MODE=none`
- **THEN** the composition root installs the none middleware, which returns the wrapped successful path without
  inspecting the authorization header

#### Scenario: JWT middleware is selected

- **WHEN** the validated configuration uses JWT mode
- **THEN** the composition root installs the JWT middleware, which validates the request and either delegates to the
  wrapped handler or returns the generic typed authentication-required failure

#### Scenario: Core handler processes authenticated pipeline

- **WHEN** the hosted handler processes an MCP POST in any supported authentication mode
- **THEN** it invokes the injected middleware interface, exhaustively maps an authentication-required result to the
  generic HTTP 401 response, and does not branch on the configured mode or read JWT-specific configuration

#### Scenario: Supported modes and factories remain exhaustive

- **WHEN** the authentication mode type or middleware registry is checked
- **THEN** every supported mode has exactly one compatible middleware factory and a missing factory is a
  type-checking failure

#### Scenario: Authentication dependency fails unexpectedly

- **WHEN** JWT middleware receives an exception that is not a documented credential or claim rejection
- **THEN** it preserves the exception for the hosted outer boundary instead of returning authentication-required,
  and the client receives the sanitized internal-error response
