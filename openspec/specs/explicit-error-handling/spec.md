# explicit-error-handling Specification

## Purpose

Define how repository-owned runtime and deployment code represents expected failures while preserving unknown
exceptions for outer boundaries.

## Requirements

### Requirement: Expected failures use typed results

Repository-owned runtime and deployment functions MUST represent an expected failure with `neverthrow` `Result` or
`ResultAsync` rather than throwing or rejecting. A caller MUST consume the result before the successful value enters
downstream application logic, and the result error type MUST enumerate only the failures that caller can handle.

#### Scenario: Synchronous parser receives invalid input

- **WHEN** a process argument, listener setting, runtime binding, hosted setting, or deployment setting fails its
  supported validation rules
- **THEN** the owning parser returns a concrete `Err` variant and does not throw that expected validation failure

#### Scenario: Asynchronous request control fails

- **WHEN** authentication, request reading, request bounds, timeout, or client cancellation produces a specified
  failure
- **THEN** the owning operation completes through a concrete `Err` variant rather than using promise rejection for
  that expected outcome

#### Scenario: Caller receives a successful result

- **WHEN** a parser or request-control operation returns `Ok`
- **THEN** the caller propagates only the refined successful value and does not retain the failure union in
  downstream domain logic

### Requirement: Error sum types preserve package ownership

Each expected-failure type MUST be owned by the package that defines the failed operation, MUST use a native
TypeScript string enum as its closed discriminator, and MUST use a discriminated union when variants carry
state-dependent details. The repository MUST NOT expose a global application error union, use `Error` as a result
error type, or retain raw third-party errors or arbitrary causes inside expected-failure values.

#### Scenario: Caller needs different recovery behavior

- **WHEN** failures from one package produce different responses, diagnostics, exit behavior, or cleanup
- **THEN** the owning error union provides distinct variants containing only the structured non-sensitive data
  required for those decisions

#### Scenario: Multiple causes have identical behavior

- **WHEN** several low-level causes intentionally produce the same external response and telemetry classification
- **THEN** the owning package projects them into one semantic failure variant rather than leaking dependency-specific
  error classes

#### Scenario: A global error container is proposed

- **WHEN** an implementation would combine unrelated process, hosted, deployment, or tooling failures into one
  `AppError`-style type
- **THEN** the implementation retains separate package-local result types and maps them at their nearest composition
  boundaries

### Requirement: Foreign exceptions are normalized selectively

An adapter that invokes Zod, JOSE, JSON decoding, MCP SDK, Web Platform, Deno, or another third-party API MUST map
only documented expected failures into its local result type. An unknown exception, rejected promise, violated
invariant, or programming defect MUST remain exceptional and MUST reach an outer exception boundary without being
misclassified as a client or configuration failure.

#### Scenario: Known dependency failure represents invalid input

- **WHEN** a specific Zod parse failure, JSON syntax failure, JOSE credential rejection, or abort condition has a
  defined application outcome
- **THEN** the owning adapter returns the corresponding local `Err` variant without exposing the foreign error

#### Scenario: Dependency throws an unknown failure

- **WHEN** an adapter receives an exception outside its documented expected classifications
- **THEN** the adapter rethrows or preserves the rejection so the outer exception boundary handles it as unexpected

#### Scenario: Hosted exception reaches the outer boundary

- **WHEN** hosted request processing fails with an unknown exception
- **THEN** the system returns a sanitized HTTP 500 response, records the internal-error outcome, and does not expose
  exception details to the client

### Requirement: Typed failures preserve existing runtime behavior

Composition boundaries MUST convert typed expected failures into the repository's existing process diagnostics,
exit behavior, HTTP statuses, JSON response bodies, telemetry outcomes, and cleanup behavior. The migration MUST NOT
change public MCP, authentication, model-context, deployment, or smoke-test contracts.

#### Scenario: Unsupported process mode is supplied

- **WHEN** process-mode parsing returns its usage failure
- **THEN** the process reports the existing usage text, exits unsuccessfully, and starts no transport

#### Scenario: Hosted request fails an expected control

- **WHEN** a hosted request result contains an authentication, origin, syntax, protocol, size, timeout, or
  client-cancellation failure
- **THEN** one centralized projection produces the existing 401, 403, 400, 413, 504, or 499 response and matching
  telemetry outcome

#### Scenario: Request processing completes through either channel

- **WHEN** a hosted request succeeds, returns a typed failure, or throws an unknown exception
- **THEN** timers, abort listeners, stream locks, and request-scoped MCP resources are released according to the
  existing lifecycle contract

#### Scenario: Optional model context is malformed

- **WHEN** optional Codex context cannot be parsed
- **THEN** model-context parsing continues to return the concrete unavailable fallback instead of exposing a new
  result burden to callers

### Requirement: Contributor guidance defines the result and exception policy

The repository MUST document the explicit-error policy in `CONTRIBUTING.md` and MUST provide a root `AGENTS.md` that
directs AI contributors to the shared policy and states the agent-relevant constraints. The guidance MUST distinguish
expected failures from unknown exceptions, require narrow package-owned unions and exhaustive handling, and prohibit
unsafe unwrapping and indiscriminate exception conversion.

#### Scenario: Human contributor reviews error guidance

- **WHEN** a contributor reads `CONTRIBUTING.md`
- **THEN** the guide explains when to return `Result` or `ResultAsync`, when exceptions remain valid, how to adapt
  third-party exceptions, and how to test every failure variant

#### Scenario: AI contributor enters the repository

- **WHEN** an AI agent reads the root `AGENTS.md`
- **THEN** it is instructed to follow `CONTRIBUTING.md`, avoid global or generic error types, preserve unknown
  exceptions, consume results explicitly, and add exhaustive error-path tests

#### Scenario: Terminal smoke assertion fails

- **WHEN** a smoke check or invariant assertion has no recovery behavior beyond terminating its command
- **THEN** the guidance permits an exception instead of requiring result plumbing through terminal tooling

### Requirement: Result dependency remains portable and verified

The repository MUST import the focused `neverthrow` dependency through Deno configuration, MUST NOT enable Node
compatibility for shared runtime code, and MUST preserve the existing Deno and Cloudflare Worker validation graphs.
Tests MUST cover every expected failure variant and verify that representative unknown exceptions retain their
exceptional behavior.

#### Scenario: Deno validates the repository

- **WHEN** formatting, linting, type checking, unit tests, integration tests, and coverage verification run
- **THEN** result-returning signatures, all expected variants, and their consuming boundaries satisfy the existing
  repository checks and coverage thresholds

#### Scenario: Cloudflare Worker is bundled

- **WHEN** Wrangler bundles the serverless entrypoint with the result dependency
- **THEN** the build succeeds without `nodejs_compat` and without introducing process-only or stdio dependencies

#### Scenario: Expected and unknown failures are injected

- **WHEN** tests inject both a documented expected failure and an unrecognized dependency exception
- **THEN** the expected failure follows its typed projection while the unknown exception follows the outer exception
  boundary
