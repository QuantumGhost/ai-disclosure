## 1. Reconcile Scope and Baseline

- [x] 1.1 Reconcile this change with the completed file layout from `consolidate-runtime-entrypoints` and place all lint implementation and tests under the final `src/tooling/lint/` structure.
- [x] 1.2 Record the current Deno-only baseline for explicit `unknown`, unsafe assertions, `z.unknown()`, `JSON.parse()`, and `Response.json()` call sites so each migration category has a verifiable zero-violation target.
- [x] 1.3 Confirm the implementation plan adds no dependency, npm-based analyzer, or `deno.lock` modification.

Implementation baseline recorded on 2026-07-23 after `consolidate-runtime-entrypoints`: 46 explicit `unknown` type
positions, 13 unsafe assertions, 2 `z.unknown()` calls, 9 `JSON.parse()` calls, and 9 `Response.json()` calls.
The implementation uses only Deno's built-in lint plugin API and the repository's existing dependencies.

## 2. Define and Test Prohibited-Type Rules

- [x] 2.1 Add in-memory `Deno.lint.runPlugin` unit fixtures for rejected lowercase `object`, unsafe `as Type`, angle-bracket assertions, and accepted `as const`, `satisfies`, `z.object(...)`, and runtime object guards.
- [x] 2.2 Implement `ai-disclosure/no-object-type` with a focused `TSObjectKeyword` diagnostic.
- [x] 2.3 Implement `ai-disclosure/no-unsafe-type-assertion` while preserving const assertions and relying on Deno's `no-non-null-assertion` for postfix assertions.
- [x] 2.4 Add unit fixtures proving built-in `no-explicit-any`, `ban-types`, and `no-non-null-assertion` complement the custom rules without duplicate or contradictory guidance.

## 3. Define and Test External-Boundary Rules

- [x] 3.1 Add in-memory unit fixtures for allowed external `unknown` values whose first semantic use is a concrete `*Schema.parse` or `*Schema.safeParse` call.
- [x] 3.2 Add rejected fixtures for `unknown` return types, model properties, exported contracts, reusable aliases, assertions, generic containers, indirect propagation, and `z.unknown()` schemas.
- [x] 3.3 Implement `ai-disclosure/no-unvalidated-unknown` with syntax-local schema recognition and direct diagnostics for each prohibited placement.
- [x] 3.4 Add accepted and rejected fixtures for `JSON.parse()` and `Response.json()` results, including syntax-error handling and direct Zod validation before field access.
- [x] 3.5 Implement `ai-disclosure/require-validated-json` for decoded JSON values that escape a specific schema parse.
- [x] 3.6 Add fixtures for Deno lint-ignore and TypeScript checker-ignore attempts that target type-safety enforcement.
- [x] 3.7 Implement `ai-disclosure/no-type-safety-ignore` and verify repository type-safety rules cannot be suppressed locally.

## 4. Migrate Production Boundaries

- [x] 4.1 Refactor Codex context and request-metadata parsing to use precise input schemas, project unrelated metadata away immediately, and keep internal resolver contracts free of raw `unknown` containers.
- [x] 4.2 Refactor hosted request-body decoding so JSON is validated before telemetry or MCP dispatch while preserving malformed-request and request-size behavior.
- [x] 4.3 Replace broad hosted runtime binding records with a Zod-validated platform projection that accepts supported bindings and discards unrelated platform values.
- [x] 4.4 Replace opaque Cloudflare execution-context and abort-reason `unknown` values with minimal structural interfaces or concrete normalized error values.
- [x] 4.5 Narrow JSON response construction to concrete response structures rather than an arbitrary `unknown` body.
- [x] 4.6 Refactor Codex smoke request rewriting and event extraction to return concrete parsed structures, reject `z.unknown()`, and eliminate the server-name assertion.

## 5. Migrate Tests and Smoke Utilities

- [x] 5.1 Replace the `Record<string, unknown>` assertions in Codex smoke tests with schema-validated test projections and retain coverage for metadata removal and preservation.
- [x] 5.2 Add or reuse specific response schemas before every nested access to `Response.json()` results in hosted handler, adapter, and process integration tests.
- [x] 5.3 Validate decoded smoke reports and deployment JSON before property access instead of relying on implicit `any`.
- [x] 5.4 Remove unnecessary `unknown` return annotations from repository-owned JSON-RPC fixture builders and use inferred or named concrete request types.
- [x] 5.5 Update smoke utilities so every external JSON response is parsed into a specific schema before use while preserving known, unknown, unavailable, latency, and concurrency scenarios.

## 6. Integrate Contributor Policy and Deno Validation

- [x] 6.1 Add the repository-local lint plugin and built-in type-safety rule configuration to `deno.jsonc`, then expose it through `deno task lint` without changing dependency or deploy configuration.
- [x] 6.2 Add the lint plugin unit tests to the unit-test and coverage targets under the final source layout.
- [x] 6.3 Add the TypeScript type-safety policy, external-boundary definition, allowed alternatives, `as const` exception, schema naming convention, and no-ignore rule to `CONTRIBUTING.md`.
- [x] 6.4 Update the documented validation sequence to run `deno task fmt`, `deno task lint`, `deno task check`, and `deno task test`, followed by the applicable Deno coverage tasks.
- [x] 6.5 Run the Deno formatter, repository lint, type checker, unit and integration suites, and both coverage thresholds; resolve all diagnostics without assertions or ignore comments.
- [x] 6.6 Verify the final diff contains no `deno.lock` change and confirm existing MCP, hosted, context, cancellation, concurrency, smoke, and deployment behavior remains unchanged.
