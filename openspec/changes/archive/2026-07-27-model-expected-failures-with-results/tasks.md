## 1. Dependency and Contributor Policy

- [x] 1.1 Add `neverthrow` to the Deno import map and lockfile, then verify that Deno resolves its ESM build without
  adding Node compatibility configuration.
- [x] 1.2 Add the authoritative expected-failure, sum-type ownership, third-party adaptation, unsafe-unwrapping, and
  exception-boundary policy to `CONTRIBUTING.md`.
- [x] 1.3 Create root `AGENTS.md` as a concise AI-facing entry point that requires `CONTRIBUTING.md`, repeats the
  explicit-error rules, and does not duplicate or weaken unrelated contributor guidance.
- [x] 1.4 Extend repository documentation or deployment-manifest tests to verify that `AGENTS.md` exists, references
  `CONTRIBUTING.md`, and that shared runtime graphs still avoid `nodejs_compat`.

## 2. Process and Deployment Results

- [x] 2.1 Update process-mode, listener-configuration, and deployment-target unit tests to assert concrete `Ok` and
  `Err` values, including every package-owned failure variant, before changing their implementations.
- [x] 2.2 Define package-local native error-kind enums and discriminated failure unions for process arguments and
  listener configuration, then make `_mode.ts` and `_serve.ts` return `Result` instead of throwing expected errors.
- [x] 2.3 Consume process results in the process composition root so valid modes start unchanged, usage failures retain
  their diagnostic and unsuccessful exit behavior, and unknown startup exceptions remain exceptional.
- [x] 2.4 Define deployment-configuration failure types, migrate both Deno and Cloudflare target parsers to `Result`,
  and update command entrypoints and tests to preserve diagnostics, arguments, and child-process exit behavior.

## 3. Hosted Configuration Results

- [x] 3.1 Update hosted configuration and adapter tests to assert structured failures for invalid bindings and
  settings while retaining equivalent normalized configuration for Deno and Cloudflare inputs.
- [x] 3.2 Replace expected Zod and binding exceptions in `_config.ts`, `_bindings.ts`, and `_runtime_config.ts` with a
  package-owned hosted-configuration result that does not expose Zod issues, raw input, or secrets.
- [x] 3.3 Change exported Deno and Cloudflare composition factories as needed to consume validated configuration or
  return typed configuration results, and migrate every repository caller to the new TypeScript contract.
- [x] 3.4 Preserve fail-closed startup and request behavior for invalid hosted configuration and add integration tests
  for self-hosted Deno, Deno Deploy composition, and Cloudflare Worker composition.

## 4. Typed Authentication Middleware

- [x] 4.1 Add authentication tests for missing, malformed, expired, incorrectly signed, wrong-algorithm, wrong-issuer,
  and invalid-claim credentials that assert one typed authentication-required result instead of rejection.
- [x] 4.2 Add an injected unknown verification-failure test proving that unrecognized exceptions are not converted to
  authentication-required and still reach the sanitized HTTP 500 and internal-error telemetry path.
- [x] 4.3 Define the package-local authentication failure enum and result type, change the middleware interface and
  exhaustive mode registry to return `ResultAsync`, and preserve none-mode pass-through behavior.
- [x] 4.4 Adapt JOSE and claim validation selectively, compose the wrapped handler only after `Ok`, map the typed
  authentication failure at the hosted boundary, and remove `AuthenticationRequiredError`.

## 5. Hosted Request-Control Results

- [x] 5.1 Add unit tests for typed origin, content-length, missing-body, oversized-body, malformed-JSON, invalid-MCP,
  timeout, and client-cancellation failures and their exact response and telemetry projections.
- [x] 5.2 Convert synchronous origin, content-length, JSON, and MCP schema decisions into package-local discriminated
  result variants without retaining raw request bodies or foreign validation errors.
- [x] 5.3 Convert streamed request reading and request-size enforcement to `ResultAsync` while preserving stream-lock
  release and leaving unknown stream failures rejected.
- [x] 5.4 Replace abort-driven expected promise rejection with typed timeout and client-cancelled outcomes while
  preserving status precedence, abort propagation, listener removal, timer cleanup, and unknown operation rejection.
- [x] 5.5 Centralize hosted failure projection to the existing 400, 401, 403, 413, 499, and 504 responses and telemetry
  outcomes, retain one outer catch for sanitized 500 handling, and remove obsolete expected-failure error classes.
- [x] 5.6 Run the hosted handler regression tests for successful MCP traffic, concurrent isolation, request-scoped
  server closure, telemetry privacy, CORS, and all expected and unexpected failure channels.

## 6. Audit and Validation

- [x] 6.1 Audit remaining production `throw`, catch, and rejected-promise sites; remove expected-failure exceptions and
  document through code structure that each remaining site is an invariant, terminal assertion, or unknown rethrow.
- [x] 6.2 Audit result usage for exhaustive consumption, package-local visibility, native enum discriminants, absence
  of global error unions or `Result<T, Error>`, and absence of unsafe unwrap helpers.
- [x] 6.3 Run `deno task fmt`, `deno task lint`, and `deno task check`, fixing all formatting, lint, type, and runtime-graph
  issues introduced by the migration.
- [x] 6.4 Run `deno task test` and confirm process, hosted, deployment, smoke, Deno Deploy, and Cloudflare bundle behavior
  remains compatible with the pre-change contracts.
- [x] 6.5 Run `deno task coverage:unit` and `deno task coverage:integration` after their corresponding test profiles are
  generated, restoring at least 90% unit and 80% integration line, branch, and function coverage.
- [x] 6.6 Run `openspec validate model-expected-failures-with-results` and confirm the completed implementation matches
  the proposal, design decisions, new explicit-error-handling requirements, and modified authentication requirement.
