## Why

Hosted MCP access currently relies on one long-lived static bearer token, while its in-process fixed-window rate limiter cannot provide consistent policy across independent serverless instances. Replacing the credential comparison with issuer-scoped JWT validation and removing the misleading application-level limiter creates a sound authentication boundary without prematurely coupling it to a separately designed distributed rate-limit system.

## What Changes

- **BREAKING** Replace server-side `MCP_AUTH_TOKEN` authentication with a configurable unauthenticated or HS256 JWT strategy.
- Add `AUTH_MODE` with supported values `none` and `jwt`, defaulting to `jwt`; reject every other value.
- In `AUTH_MODE=none`, skip bearer credential validation entirely and do not require or consume `JWT_ISSUER` or `JWT_SECRET`.
- In `AUTH_MODE=jwt`, require valid `JWT_ISSUER` and `JWT_SECRET` configuration and require bearer JWTs to have a valid HS256 signature, an `iss` claim equal to `JWT_ISSUER`, and a valid future `exp` claim; do not require or consume `sub` in this change.
- Introduce one authentication middleware contract; select the none or JWT implementation through an exhaustive mode-to-factory registry at handler composition time, with no mode-specific conditional branches in the core request handler.
- **BREAKING** Remove the built-in fixed-window rate limiter, its injectable application interface, its HTTP 429 branch, and the `MCP_RATE_LIMIT_REQUESTS` / `MCP_RATE_LIMIT_WINDOW_MS` hosted configuration.
- Defer all replacement rate-limit identity, storage, consistency, and platform integration decisions to a separate OpenSpec change.
- Preserve the current unauthenticated health/readiness routes, origin validation order, sanitized telemetry, and common Deno Deploy, Cloudflare Workers, and self-hosted Deno behavior.
- Update tests, smoke tooling, deployment instructions, and operator documentation for both credential-free none mode and issued-JWT client access.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `hosted-mcp-deployment`: Replace static-token authentication with an explicit default-on `none|jwt` authentication mode, conditionally require HS256 issuer/secret configuration, and remove the serverless-inconsistent application rate limiter and its configuration.

## Impact

- Hosted configuration and platform bindings in `src/hosted/config.ts`, `src/hosted/bindings.ts`, and the Deno/Cloudflare adapters.
- Authentication and request-control flow in `src/hosted/handler.ts`.
- A new hosted authentication middleware boundary and shared runtime composition path used by both Deno and Cloudflare adapters.
- Rate-limit types, fixed-window state, telemetry outcomes, and tests in `src/hosted/capabilities.ts` and `src/hosted/capabilities.test.ts`.
- Unit and integration fixtures that currently use `MCP_AUTH_TOKEN` or compare raw bearer tokens.
- Hosted and Codex smoke runners, deployment regression tests, `README.md`, `ARCHITECTURE.md`, and secret-provisioning guidance.
- The Deno dependency graph may gain a JWT implementation compatible with Deno Deploy and Cloudflare Workers, unless the implementation uses the Web Crypto API directly.
- Existing hosted environments must either explicitly choose unauthenticated operation or satisfy the default JWT mode by replacing server-side `MCP_AUTH_TOKEN` with an issuer, an HS256 secret, and operator-issued bearer JWTs.
