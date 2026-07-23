## 1. Authentication Middleware Boundary

- [ ] 1.1 Add the Web Crypto-compatible `jose` dependency to `deno.jsonc` and refresh the locked dependency graph.
- [ ] 1.2 Define one authentication middleware wrapper interface and the shared hosted POST handler/result types needed to delegate or short-circuit without exposing mode-specific data.
- [ ] 1.3 Implement JWT middleware in `src/hosted/auth.ts` with an HS256-only verifier that requires the configured issuer plus `iss` and future `exp` claims, immediately validates the verified payload with a named Zod schema, and never propagates claims or credentials to the wrapped handler.
- [ ] 1.4 Implement none middleware against the same interface so it delegates directly without reading or validating the authorization header.
- [ ] 1.5 Implement an exhaustive `AuthMode` to middleware-factory registry and registry lookup for composition, without `if`, `else`, or `switch` mode selection in the handler or per-request path.
- [ ] 1.6 Add shared middleware contract tests plus focused JWT tests for valid tokens with and without `sub`, malformed compact values, non-HS256 algorithms, wrong signatures, issuer mismatch, missing/invalid/expired expiration, sanitized failures, and none-mode delegation.

## 2. Hosted Configuration and Bindings

- [ ] 2.1 Replace `authToken` with a discriminated `authMode: "none" | "jwt"` hosted configuration that defaults to JWT, includes validated issuer/secret fields only in JWT mode, and contains no JWT fields in none mode.
- [ ] 2.2 Add the `AUTH_MODE`, `JWT_ISSUER`, and `JWT_SECRET` platform bindings and remove server-side `MCP_AUTH_TOKEN` in `src/hosted/bindings.ts` while preserving the concrete validated boundary model.
- [ ] 2.3 Remove all application rate-limit configuration fields and defaults, including `rateLimitRequests`, `rateLimitWindowMs`, `DEFAULT_RATE_LIMIT_REQUESTS`, and `DEFAULT_RATE_LIMIT_WINDOW_MS`, from the hosted input type, parsed runtime configuration, and validation schema.
- [ ] 2.4 Remove all rate-limit environment and platform bindings, including `MCP_RATE_LIMIT_REQUESTS` and `MCP_RATE_LIMIT_WINDOW_MS`, from binding-name registries, binding types, boundary schemas, transforms, Deno environment reads, Cloudflare configuration, and committed Wrangler variables.
- [ ] 2.5 Remove remaining rate-limit configuration references from test fixtures, expected configuration objects, deployment regression assertions, smoke/runtime setup, `README.md`, and `ARCHITECTURE.md`; legacy environment values outside the application may remain but must not be read or documented as supported settings.
- [ ] 2.6 Update configuration and adapter unit tests to cover default JWT mode, explicit JWT mode, missing and invalid conditional JWT settings, explicit none mode without JWT settings, ignored stale JWT strings in none mode, invalid mode rejection, non-string bindings, legacy static-token rejection, and ignored legacy rate-limit bindings.

## 3. Handler and Rate-Limit Removal

- [ ] 3.1 Add one shared hosted composition function that resolves the middleware from the exhaustive registry and is used by both Deno and Cloudflare adapters.
- [ ] 3.2 Refactor `createHostedRequestHandler` to receive and unconditionally compose the authentication middleware, with no references to `authMode`, JWT settings, or mode-specific `if`/`else`/`switch` logic.
- [ ] 3.3 Remove `RateLimiter`, `RateLimitDecision`, `FixedWindowRateLimiter`, the optional handler dependency, fixed-window tests, and the `rate_limited` telemetry outcome from `src/hosted/capabilities.ts` and related tests.
- [ ] 3.4 Remove the limiter call, HTTP 429 branch, `Retry-After` generation, and all authentication identity propagation from `src/hosted/handler.ts`.
- [ ] 3.5 Update handler tests with injected fake middleware to prove mode independence, then cover omitted-mode JWT defaults, explicit JWT mode with real signed tokens and all invalid JWT classes, none mode with absent and malformed credentials, valid dispatch in both modes, repeated requests without application-generated 429 responses, and preservation of CORS, telemetry, origin-validation, and health/readiness behavior.

## 4. Runtime, Smoke, and Deployment Coverage

- [ ] 4.1 Update Deno/Cloudflare adapters and serverless tests to use the shared composition function and assert identical default-JWT, explicit-JWT, and none-mode middleware behavior on both platforms.
- [ ] 4.2 Update hosted process integration fixtures to cover JWT mode with issued tokens and none mode without JWT settings, including invalid/expired JWT rejection only in JWT mode and credential-free acceptance in none mode.
- [ ] 4.3 Make hosted and Codex smoke clients capable of omitting the bearer header for none mode; when `MCP_AUTH_TOKEN` is present, document and treat it strictly as a client-local issued compact JWT rather than server configuration.
- [ ] 4.4 Add an explicit production-safe `AUTH_MODE=jwt` default where platform configuration is committed, and update deployment regression tests and provisioning guidance for conditional `JWT_ISSUER` / secret-managed `JWT_SECRET` values without reintroducing removed rate-limit settings.
- [ ] 4.5 Verify the Cloudflare bundle and Deno/serverless integration paths include the selected JWT implementation without introducing Node-only runtime dependencies.

## 5. Documentation and Migration

- [ ] 5.1 Update `README.md` hosted configuration, local run, Codex registration, smoke, deployment, troubleshooting, and secret-provisioning sections with separate none-mode and JWT-mode instructions, the default-JWT behavior, and no advertised application rate-limit configuration.
- [ ] 5.2 Update `ARCHITECTURE.md` to document the unified authentication middleware contract, exhaustive factory registry, branch-free core handler, conditional HS256 verification, claim validation and privacy, configuration ownership, the security-control order without rate limiting, and why the serverless-inconsistent limiter was removed.
- [ ] 5.3 Document the absence of application-level rate limiting and defer replacement identity, consistency, storage, and platform decisions to a separate OpenSpec change.
- [ ] 5.4 Document migration from server-side `MCP_AUTH_TOKEN` to either explicit none mode or default JWT mode, including JWT token issuance prerequisites, the security risk of none mode, removal of legacy limiter settings, and rollback to the prior protected credential.

## 6. Validation

- [ ] 6.1 Run `deno task fmt`, `deno task lint`, and `deno task check`, and resolve all formatting, boundary-validation, and type-safety findings.
- [ ] 6.2 Run `deno task test` and confirm unit and integration behavior passes with real signed JWT fixtures.
- [ ] 6.3 Produce fresh raw profiles and run `deno task coverage:unit` and `deno task coverage:integration`, maintaining at least 90% unit and 80% integration line, branch, and function coverage.
- [ ] 6.4 Search production code, runtime/deployment configuration, tests, and user documentation for `MCP_RATE_LIMIT_`, `rateLimitRequests`, `rateLimitWindowMs`, `DEFAULT_RATE_LIMIT_REQUESTS`, and `DEFAULT_RATE_LIMIT_WINDOW_MS`, and remove every supported-configuration reference or implementation residue.
