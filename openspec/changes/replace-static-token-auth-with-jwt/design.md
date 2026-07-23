## Context

The hosted HTTP boundary currently accepts one static bearer credential from `MCP_AUTH_TOKEN`, hashes the configured and supplied values, compares the digests, and uses that digest as the fixed-window rate-limit identity. The same configuration and handler run on Deno Deploy, Cloudflare Workers, and self-hosted Deno, while local stdio mode has no hosted authentication concern.

The new boundary supports an explicit `AUTH_MODE` switch. Its default `jwt` mode verifies operator-issued JWTs with HS256 using `JWT_ISSUER` and `JWT_SECRET`; its `none` mode performs no credential validation and does not require JWT configuration. In JWT mode, headers and payloads are external input, so decoded claims must be validated into a narrow internal structure before the handler uses them. Credentials and claims must remain outside telemetry and error responses.

The current `FixedWindowRateLimiter` keeps counters in one process or Worker instance. In serverless deployments, requests for the same client can reach independent instances with unrelated counters, so the apparent application-wide configuration does not define an enforceable application-wide policy. This change removes that implementation and leaves replacement rate limiting to a separate design that can choose identity, consistency, storage, and platform boundaries explicitly.

## Goals / Non-Goals

**Goals:**

- Replace static-token equality with algorithm-pinned HS256 JWT verification in every hosted runtime.
- Support explicit unauthenticated hosted operation through `AUTH_MODE=none` while keeping JWT validation enabled by default.
- In JWT mode, require an exact configured issuer and a future expiration time for every accepted token.
- Remove the built-in rate limiter, its configuration, its injectable capability, and application-generated rate-limit responses.
- Keep configuration parsing, authentication semantics, error responses, and tests consistent across Deno and Cloudflare adapters.
- Preserve the existing origin, request-size, timeout, telemetry, health, readiness, and stateless MCP behavior other than rate limiting.

**Non-Goals:**

- Add token issuance, refresh, revocation, introspection, or an identity-provider integration to this service.
- Support asymmetric JWT algorithms, multiple issuers, multiple active HMAC secrets, `kid`-based rotation, or audience configuration.
- Support authentication modes other than `none` and `jwt`, per-route authentication policies, or runtime mode changes without reconstructing the handler.
- Require or use `sub`, or use any JWT claim for rate limiting, MCP model attribution, authorization scopes, billing, or entitlement decisions.
- Design a replacement distributed, platform-backed, gateway, or per-tenant rate-limit system.
- Change local stdio behavior or make health and readiness routes require authentication.

## Decisions

### Model authentication mode as a fail-closed discriminated configuration

Add `AUTH_MODE` to the shared platform binding contract and parse it as `none | jwt`, with a default of `jwt`. Invalid values always fail configuration parsing. Omitting `AUTH_MODE` therefore preserves authentication rather than silently exposing the endpoint.

Represent the internal hosted configuration as a discriminated union over the existing common request and telemetry settings:

- `authMode: "jwt"` includes validated `jwtIssuer` and `jwtSecret` fields; and
- `authMode: "none"` contains no JWT fields.

When the effective mode is `jwt`, missing or invalid `JWT_ISSUER` / `JWT_SECRET` fails at the existing configuration boundary. When the effective mode is `none`, the parser does not require or validate those two values and omits them from the internal configuration even if stale string bindings remain in the environment. Non-string platform bindings still fail the generic external binding validation before mode-specific construction.

A shared composition root selects one immutable authentication middleware when it creates the hosted request handler. The core handler does not inspect `authMode` or JWT configuration. JWT middleware evaluates the bearer header on every MCP POST. None middleware delegates without parsing or validating the `Authorization` header, so missing, malformed, expired, or otherwise invalid bearer values do not produce authentication failures. Origin, size, timeout, method, and path controls remain active in both modes.

### Compose authentication through one middleware contract

Define a hosted authentication middleware contract using the standard wrapper shape: a middleware accepts the next hosted POST handler and returns a handler of the same type. Both implementations therefore participate in the same request pipeline:

- the none middleware delegates directly to the next handler without reading authorization data; and
- the JWT middleware validates the bearer credential, delegates on success, and short-circuits with the existing generic unauthorized result on expected authentication failure.

The middleware result must continue through the existing CORS and telemetry finalization path so JWT rejection retains sanitized `unauthorized` telemetry and the correct allowed-origin headers. The middleware contract must not expose decoded claims, raw tokens, issuer secrets, or mode-specific configuration to the next handler.

Create an exhaustive factory registry keyed by the `AuthMode` union. Each factory accepts the common validated authentication configuration and returns the shared middleware interface. The composition root selects the factory by registry lookup and wraps the core handler exactly once. Use `satisfies Record<AuthMode, AuthenticationMiddlewareFactory>` or an equivalent fully typed construction so adding a future mode produces a compile-time missing-factory error.

Mode selection must not be implemented with `if`, `else`, or `switch` branches in `src/hosted/handler.ts` or elsewhere in the per-request path. The only behavioral variation is the middleware instance selected by the registry during composition. This keeps routing, origin handling, request bounds, MCP dispatch, telemetry, and tests independent of authentication modes.

### Use a Web Crypto-compatible JWT library and pin verification to HS256

Add a small `src/hosted/auth.ts` boundary backed by `jose`, which works with the Web Crypto APIs available in Deno Deploy and Cloudflare Workers. The JWT middleware factory constructs the verifier from the validated issuer and UTF-8 secret once when the hosted handler is composed. For each request, the middleware extracts the bearer credential and calls `jwtVerify` with:

- `algorithms: ["HS256"]` to prevent algorithm confusion and reject `none` or asymmetric algorithms;
- `issuer: config.jwtIssuer` for exact `iss` matching; and
- required claims including `iss` and `exp`.

Immediately parse the verified payload with a named Zod schema that accepts concrete `iss` and `exp` fields. No decoded claim leaves the authentication module or reaches the wrapped handler; the JWT header, complete payload, signature, and raw token remain private to the middleware. A token may contain `sub`, but this change neither requires nor consumes it.

Expected JWT format, signature, algorithm, issuer, and expiration failures map to the existing generic HTTP 401 response with `WWW-Authenticate: Bearer`. Unexpected runtime or cryptographic failures continue through the handler's sanitized HTTP 500 path. This preserves operational diagnostics without exposing why a credential failed.

Using a maintained JWT implementation is preferable to implementing compact JWT parsing, base64url handling, NumericDate validation, and signature verification locally. Direct Web Crypto would reduce one dependency but would create security-sensitive code and a larger test surface.

### Replace the server static-token binding with conditional JWT settings

Change the internal configuration from `authToken` to the `authMode` discriminant and JWT-only `jwtIssuer` / `jwtSecret` fields. The shared platform binding contract exposes `AUTH_MODE`, `JWT_ISSUER`, and `JWT_SECRET` for authentication and removes `MCP_AUTH_TOKEN` as a server-side setting.

In JWT mode, `JWT_ISSUER` must be non-empty and contain no surrounding whitespace. It is compared exactly and is not URL-normalized. `JWT_SECRET` must contain no surrounding whitespace and encode to at least 32 bytes, matching the 256-bit minimum expected for HS256 key material. Both values are required. In none mode, neither value is required or validated. The existing configuration timing remains: Deno parses configuration before starting its listener, while Cloudflare parses it on the first request that constructs the cached handler.

The bearer JWT is a client credential, not server configuration. Client and smoke environments may continue to use a client-local variable such as `MCP_AUTH_TOKEN` to pass the issued compact JWT to Codex; that variable is no longer read by the hosted server configuration boundary.

### Remove application-level rate limiting instead of adapting it to JWT

Delete `RateLimiter`, `RateLimitDecision`, `FixedWindowRateLimiter`, its tests, and the optional `rateLimiter` handler dependency. Remove `rateLimitRequests` and `rateLimitWindowMs` plus their defaults and bindings from hosted configuration, and remove `MCP_RATE_LIMIT_REQUESTS` / `MCP_RATE_LIMIT_WINDOW_MS` from `wrangler.jsonc` and operator documentation. Existing values may remain as unrelated platform bindings during rollout, but the application does not read them or alter behavior based on them.

Remove the authentication identity return value, the `RateLimiter.check` call, the HTTP 429 response, `Retry-After` generation, and the `rate_limited` telemetry outcome. The remaining request-size and execution-time bounds still protect individual requests, but the application intentionally maintains no request counters or cross-request quota state.

Adapting the fixed-window map to use `sub` was considered and rejected. It would rename the key without solving serverless consistency, would force a subject requirement solely for an unsound limiter, and would make the later rate-limit design inherit identity semantics that have not been evaluated.

### Keep authentication at the existing HTTP security boundary

The request order becomes origin validation, invocation of the configured authentication middleware, declared-size validation, streamed-size validation, JSON parsing, and MCP dispatch under the request timeout. The core handler invokes the same composed interface in every mode; mode-specific behavior exists only inside the selected middleware implementation. Health and readiness responses remain fixed unauthenticated objects. JWT payloads are never forwarded to the MCP server or model-context resolver.

### Test with real signed JWTs at the boundary

Unit-test the middleware contract and full mode matrix. A fake middleware must demonstrate that the core handler composes and invokes the interface without knowing a mode. Registry tests must prove that each supported mode resolves to its middleware and that the factory record is exhaustive at compile time. Omitted `AUTH_MODE` must behave as JWT mode and fail without valid JWT configuration. Explicit JWT mode uses deterministic test secrets and short-lived HS256 tokens and covers valid tokens with and without `sub`, wrong algorithms, wrong secrets, issuer mismatch, missing or expired expiration, malformed compact values, and generic 401 responses. None middleware must start without JWT settings and accept requests with absent, malformed, expired, or otherwise invalid authorization headers. Handler tests must also prove that repeated accepted requests do not encounter the removed application-generated 429 path.

Adapter and process integration tests must verify identical Deno/Cloudflare behavior for default JWT, explicit JWT, and none modes. Deployment regression tests must conditionally require `JWT_ISSUER` and secret-managed `JWT_SECRET` for JWT mode without embedding either a secret or production token. Smoke runners either omit credentials for none mode or consume an already issued JWT and do not need access to `JWT_SECRET` unless a test harness explicitly owns token issuance.

## Risks / Trade-offs

- [A leaked HS256 secret lets an attacker mint accepted credentials] -> Require at least 32 bytes of secret material, keep it only in platform secret stores, never expose it to clients, and document immediate secret replacement plus token reissuance after compromise.
- [Single-secret validation has no seamless key rotation] -> Treat rotation as a coordinated deployment and token reissuance; add multiple-key or `kid` support only as a separate change if zero-downtime rotation becomes necessary.
- [No audience validation permits replay to another service sharing the same issuer and secret] -> Require a service-dedicated issuer/secret pair operationally; introduce `JWT_AUDIENCE` in a future change if credentials must share an issuer across services.
- [Strict expiration checks depend on synchronized clocks] -> Rely on managed platform clocks and host time synchronization; do not add an unrequested configurable tolerance in this change.
- [`AUTH_MODE=none` exposes the MCP endpoint without access authentication] -> Keep JWT as the default, reject misspelled modes, require explicit none configuration, retain origin/size/timeout controls, and document none mode for intentionally trusted or externally protected deployments only.
- [Stale JWT variables in none mode can make operators believe authentication is active] -> Treat `AUTH_MODE` as the sole mode selector, expose the effective mode in configuration-focused diagnostics without logging secrets, and document that JWT values are ignored while none mode is active.
- [Middleware factories and the mode union can drift apart] -> Declare the registry with an exhaustive `Record<AuthMode, AuthenticationMiddlewareFactory>` constraint and cover both registered implementations through the shared contract tests.
- [Removing the limiter increases exposure to request floods and credential abuse] -> Preserve strict request-size and timeout bounds, document that no application quota is enforced, and use an operator-controlled edge control only as an interim deployment safeguard until the separate rate-limit design is implemented.
- [The breaking configuration change can interrupt existing clients] -> Use an explicit mode-aware cutover and retain the prior deployment configuration for rollback until the selected none or JWT client path is confirmed.

## Migration Plan

1. Choose `AUTH_MODE=jwt` for authenticated deployments or explicitly choose `AUTH_MODE=none` only where unauthenticated access is intended and protected by the deployment boundary.
2. For JWT mode, generate and store a dedicated HS256 secret of at least 32 bytes, choose the exact issuer string, and add `JWT_ISSUER` / `JWT_SECRET` to each hosted platform configuration store without removing rollback material.
3. For JWT mode, issue expiring HS256 JWTs for clients with the configured `iss` and `exp`; `sub` is optional and ignored by this service.
4. Deploy the new server. JWT-mode clients send issued JWTs in the bearer header; none-mode clients send no credential and require no JWT provisioning. There is no dual static-token/JWT acceptance period.
5. Confirm the selected mode: JWT rejects missing and invalid credentials, while none accepts credential-free requests. Confirm both modes have no application-generated rate-limit responses.
6. Remove the obsolete server-side `MCP_AUTH_TOKEN`, `MCP_RATE_LIMIT_REQUESTS`, and `MCP_RATE_LIMIT_WINDOW_MS` configuration after the cutover is stable. Remove JWT values as well when the selected mode is none.

Rollback restores the previous application version and its protected `MCP_AUTH_TOKEN`, then restores client credentials that match that version. No data migration or persistent state rollback is required.

## Open Questions

None. Audience validation, multi-key rotation, token issuance, and all replacement rate-limit decisions are intentionally deferred rather than left implicit.
