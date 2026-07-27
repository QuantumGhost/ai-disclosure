## Context

Repository-owned expected failures currently use several implicit channels. Process and deployment parsers throw
generic or custom errors, hosted authentication throws `AuthenticationRequiredError`, hosted request parsing throws
private error classes, cancellation rejects a promise, and Zod, JOSE, JSON, MCP SDK, Web Platform, and Deno APIs can
throw or reject independently. The hosted handler already aggregates most request exceptions into sanitized HTTP
responses, but function signatures do not distinguish an expected failure from a defect or an unknown dependency
failure.

The change crosses the process, hosted, and deployment packages and introduces a dependency into both Deno and
Cloudflare Worker graphs. Existing public MCP behavior, HTTP responses, process behavior, telemetry, cancellation
cleanup, package boundaries, Deno-native lint workflow, and coverage thresholds must remain stable. The repository
has no root `AGENTS.md`; this change will create one rather than assuming an untracked instruction file exists.

`neverthrow` is a focused result library with an ESM build and no declared runtime dependencies. Its npm metadata
declares Node 18 or newer, so repository checks and the existing Cloudflare bundle test, rather than package metadata
alone, will determine whether it is portable enough for the supported runtime graphs.

## Goals / Non-Goals

**Goals:**

- Make repository-owned expected failures visible in TypeScript signatures with `Result` or `ResultAsync`.
- Give each package a narrow, semantically owned error sum type that supports exhaustive handling.
- Translate known third-party failures at explicit adapters without hiding unknown exceptions or programming errors.
- Centralize conversion from typed failures to HTTP responses, telemetry outcomes, diagnostics, and process exits.
- Preserve all externally observable runtime, security, deployment, and smoke-test behavior.
- Give human and AI contributors one documented policy for selecting results versus exceptions.

**Non-Goals:**

- Prove that TypeScript functions cannot throw or that a `ResultAsync` cannot reject.
- Convert every terminal smoke assertion, invariant check, SDK failure, network failure, or runtime failure into a
  domain error.
- Introduce a global `AppError`, expose third-party error classes in package contracts, or retain arbitrary causes
  inside expected-failure values.
- Add an ESLint toolchain, framework, generic repository-local result implementation, or unsafe unwrapping policy.
- Change HTTP status codes, JSON-RPC payloads, authentication rules, model-context semantics, telemetry fields,
  deployment formats, or public MCP interfaces.

## Decisions

### 1. Maintain separate expected-failure and exception channels

A failure belongs in `Result` when it is caused by supported external input or an anticipated operational condition
and the caller has a defined alternative behavior such as returning a response, reporting usage, exiting with a
known code, or selecting a fallback. Invalid arguments, invalid configuration, authentication rejection, invalid
request content, request bounds, timeout, and cancellation meet this definition.

Unknown dependency failures, violated invariants, unreachable states, and programming defects remain exceptions.
Repository-owned code MUST NOT intentionally throw an expected-failure value. Runtime and third-party code can still
throw or reject, so outer process and HTTP boundaries remain responsible for safe termination, sanitized HTTP 500
responses, and telemetry.

This policy is preferred over a literal exception-free goal because TypeScript has no checked exceptions or effect
system. It preserves the diagnostic stack and fail-fast behavior of unexpected failures instead of silently
reclassifying them as recoverable domain states.

### 2. Use `neverthrow` directly without a repository-wide wrapper

Add `neverthrow` through the Deno import map and use `Result<T, E>` for synchronous work and `ResultAsync<T, E>` for
asynchronous composition. Do not create a generic `_result.ts` facade: it would add a shallow pass-through module,
hide the established API, and make interoperability with library helpers harder.

Callers MUST consume results through explicit matching or composition. Production code MUST NOT call unsafe unwrap
helpers. `ResultAsync.fromPromise` or equivalent catch-all helpers MUST be used only when every rejection from that
specific operation is intentionally the same expected failure; otherwise an adapter must classify known failures
selectively and rethrow unknown values.

No second lint toolchain will be added for must-use enforcement. The initial change relies on narrow function
signatures, explicit consumption at each caller, unit tests for every variant, and normal Deno type checking. A
future Deno-native enforcement mechanism can be proposed separately if ignored results become an observed problem.

### 3. Keep error sum types package-local and behavior-oriented

Each owning package defines only the failures its callers need to distinguish. A closed error discriminator uses a
native TypeScript string enum, and state-dependent details use a discriminated union. Error values carry structured,
non-sensitive data needed for recovery or presentation; they do not carry a generic `Error`, raw `unknown`, a Zod
issue tree, a JOSE error, or an arbitrary exception cause.

There will be no global application error union. Process argument, listener configuration, hosted configuration,
authentication, hosted request control, and deployment configuration remain separate domains. Variants that always
produce the same behavior are collapsed: for example, malformed, expired, and unverifiable JWTs all become one
authentication-required failure because the public response and telemetry must not reveal why verification failed.

Human-readable messages are produced at the process, deployment-command, or HTTP presentation boundary. This keeps
message wording from becoming a semantic discriminator and prevents a low-level package from owning exit or HTTP
policy.

### 4. Normalize known foreign exceptions at the adapter that owns the dependency

Zod boundary parsers use `safeParse` and project failed validation into a local configuration or request variant.
JSON decoding catches only `SyntaxError` as invalid input. JOSE verification maps token- and claim-validation errors
that represent rejected credentials into the authentication-required variant. Abort signals are normalized into
local timeout or client-cancelled variants.

An adapter rethrows an unrecognized exception instead of mapping it to a broad dependency failure. MCP SDK, stream,
Web Platform, Deno, and telemetry calls therefore retain an exceptional channel for failures that have no specified
recovery behavior. The hosted outer boundary catches these failures, emits only sanitized response data, classifies
them as internal errors, and preserves cleanup. Process and deployment entrypoints allow unknown failures to reach
the runtime after handling their typed expected outcomes.

### 5. Project typed failures once at composition boundaries

Process and deployment parsers return package-owned results. Their command entrypoints match expected failures into
the existing diagnostic text and unsuccessful exit behavior. Successful values remain refined configuration or
target types, so downstream code has no failure union to propagate.

Hosted configuration adapters return a common typed configuration result. Deno startup consumes configuration
failure before starting a listener. Cloudflare's native `fetch` boundary converts invalid configuration into a
fail-closed sanitized response rather than letting an expected configuration problem masquerade as a programming
error.

An exported source-package factory that currently parses external configuration while promising only a handler or
server cannot preserve both that signature and the explicit-failure policy. Such a factory will either accept an
already validated configuration or return a typed result, and repository callers will migrate atomically. This is a
repository composition-API break, but root process invocation, serverless invocation, HTTP behavior, and MCP
protocol contracts remain stable.

Within hosted request processing, authentication and request-control helpers return typed results. One projection
function maps the combined request failure to the existing response status, JSON body, telemetry outcome, method,
and availability behavior. The outer `try`/`catch` remains only for unknown exceptions. `finally` blocks continue to
release stream locks, remove abort listeners, clear timers, and close request-scoped MCP servers regardless of which
channel completes.

### 6. Preserve authentication middleware while making its failure channel explicit

The exhaustive authentication-mode registry and middleware composition remain. The wrapped handler contract changes
so authentication middleware returns a typed authentication result instead of throwing
`AuthenticationRequiredError`. None mode returns the wrapped successful path without inspecting credentials. JWT
mode returns authentication-required for every specified credential rejection, then invokes the wrapped handler
only after successful verification.

Unknown JOSE, schema, or runtime exceptions are not converted to authentication-required. They remain rejected and
reach the hosted exception boundary, which produces the existing sanitized internal-error response. This prevents
programming or dependency failures from being mislabeled as client authentication failures.

### 7. Leave error-free fallbacks and terminal smoke assertions unchanged

Model-context parsing already defines malformed optional context as an unavailable model context, so it continues to
return a concrete domain value rather than exposing a result that every caller must handle. Smoke commands and their
assertion helpers remain allowed to throw when a failed check has no recovery path beyond terminating the command.
Unknown rethrows and invariant exceptions also remain, which avoids low-value result plumbing through terminal
tooling.

### 8. Document the policy for both human and AI contributors

`CONTRIBUTING.md` gains the authoritative error-handling policy. A new root `AGENTS.md` requires AI contributors to
read and follow `CONTRIBUTING.md` and repeats the operational rules most likely to affect generated code: use typed
results for expected failures, own narrow unions locally, normalize only known foreign exceptions, preserve an outer
exception boundary, avoid unsafe unwraps, and add exhaustive tests.

The two documents will not duplicate unrelated repository guidance. `CONTRIBUTING.md` remains the complete shared
policy; `AGENTS.md` is a concise agent-facing entry point and must not weaken or contradict it.

### 9. Verify failure semantics and both runtime graphs

Unit tests replace expected `assertThrows` and `assertRejects` cases with assertions over concrete `Err` variants and
cover every success and failure variant. Hosted tests verify the complete typed-failure-to-response and telemetry
mapping, including 400, 401, 403, 413, 499, and 504 paths. Injected unknown exceptions verify that they are not
misclassified and still produce sanitized HTTP 500 behavior.

Integration tests retain process exit, Deno and Cloudflare parity, cancellation, concurrency, deployment, and bundle
coverage. The full formatting, lint, type-checking, unit, integration, and coverage workflow remains required.

## Risks / Trade-offs

- [Risk] Result types spread through multiple layers and increase change amplification. → Keep unions package-local,
  refine at the boundary, and project failures at the nearest composition root instead of exporting one global
  error type.
- [Risk] A catch-all adapter converts a programming defect into an ordinary failure. → Classify only documented
  foreign exceptions, rethrow unknown values, and test both known and unknown injected failures.
- [Risk] A `Result` is silently ignored because TypeScript has no must-use semantics. → Keep calls visible, consume
  each result immediately, prohibit unsafe unwraps, and defer lint enforcement unless a Deno-native approach is
  justified by observed mistakes.
- [Risk] Long `map`/`mapErr`/`andThen` chains become harder for humans and AI agents to read. → Prefer short
  compositions and explicit boundary matching; split only when a helper owns a real parsing or adaptation decision.
- [Risk] Expected failures lose stack traces. → Expected failures use structured values and telemetry categories;
  unexpected failures remain exceptions with their original stacks.
- [Risk] `neverthrow` or its transitive bundle is incompatible with a supported runtime. → Use the ESM import,
  retain no Node compatibility flag, and require Deno checks plus the Cloudflare bundle regression test before the
  migration is accepted.
- [Risk] Refactoring request cancellation changes cleanup or status precedence. → Preserve the existing timeout,
  client-abort, stream-lock, listener, timer, and MCP server lifecycle tests before removing exception classes.

## Migration Plan

1. Add the dependency, `CONTRIBUTING.md` policy, and root `AGENTS.md`; verify Deno resolution and Cloudflare bundling.
2. Migrate low-risk synchronous process and deployment parsers and update their unit and entrypoint tests.
3. Migrate hosted binding and configuration parsing while preserving identical Deno and Cloudflare normalized
   configuration and fail-closed behavior.
4. Change authentication middleware to return a typed result, classify known JOSE and schema failures, and verify
   unknown failures still reach the internal-error boundary.
5. Migrate hosted origin, body, size, timeout, cancellation, and protocol failures; centralize their response and
   telemetry projection while retaining the unknown-exception catch and all cleanup.
6. Remove obsolete expected-failure error classes and expected-path `throw` statements, then run formatting, lint,
   checking, unit tests, integration tests, and both coverage tasks.

The change has no persisted-data or public protocol migration. Rollback consists of reverting the internal
signature migration and dependency while retaining the unchanged external contracts; no data repair or coordinated
deployment rollback is required.

## Open Questions

None. The implementation may refine variant names and package-local file placement as long as it preserves the
specified ownership, exception-boundary, and observable-behavior requirements.
