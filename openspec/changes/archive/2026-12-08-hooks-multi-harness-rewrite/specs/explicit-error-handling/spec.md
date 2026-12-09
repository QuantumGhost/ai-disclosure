## ADDED Requirements

### Requirement: Foreign exceptions are normalized selectively at adapter boundaries

An adapter that invokes Zod, JSON decoding, the filesystem, a harness SDK, or another third-party API MUST map only
documented expected failures into its local result type and MUST create a safe local origin trace without retaining
the foreign failure. An unknown exception or programming defect MUST remain exceptional and reach the hook process
boundary unchanged.

#### Scenario: Known dependency failure represents invalid input
- **WHEN** a specific schema parse failure, JSON syntax failure, or documented filesystem error has a defined hook
  outcome
- **THEN** the owning adapter returns the corresponding local `Err` variant with a safe origin trace and without
  exposing or retaining the foreign error

#### Scenario: Dependency throws an unknown failure
- **WHEN** an adapter receives an exception outside its documented expected classifications
- **THEN** the adapter rethrows or preserves the rejection so the hook process boundary handles it as unexpected

#### Scenario: Unknown exception reaches the hook process boundary
- **WHEN** hook processing fails with an unknown exception
- **THEN** the boundary reports the original `Error`, message and stack, on stderr, writes `{}` on stdout, exits zero,
  and exposes no exception detail in the harness output

### Requirement: Expected hook failures are classified by the stage that produced them

An expected failure MUST be classified by the stage that produced it, and each stage MUST project its own documented
output. An **input or payload boundary failure** (undecodable stdin JSON, a decoded payload that is not an object, or an
invalid or unrecognized hook event) MUST write `{}` on stdout and exit zero. A **dedupe or state failure** (a session
identifier that is invalid or path-like even though the model context parsed cleanly, or a corrupt, unreadable, or
unwritable state file or directory) MUST skip state persistence, write one static sanitized diagnostic line on stderr,
and still emit the rendered model-context injection block before exiting zero. Neither category MUST print a diagnostic
to stdout or include external input, credentials, identifiers, or payload values in a diagnostic.

#### Scenario: Stdin cannot be decoded
- **WHEN** the hook receives malformed JSON or a payload that is not an object
- **THEN** it writes `{}`, writes at most one static diagnostic line to stderr, and exits zero

#### Scenario: Hook event is unrecognized
- **WHEN** a decoded payload carries an event name the adapter does not register or fails its event schema
- **THEN** the adapter writes `{}` and does not attempt injection

#### Scenario: Session identifier is invalid after a successful context parse
- **WHEN** the model context parses cleanly but the session identifier is empty, path-like, or otherwise rejected
- **THEN** the adapter skips persistence, logs one static diagnostic, and still emits the rendered injection block

#### Scenario: State store fails after a successful context parse
- **WHEN** reading or writing dedupe state fails although the model context is valid
- **THEN** the adapter logs one static diagnostic, emits the rendered injection block, performs no retry inside the same
  invocation, and exits zero

### Requirement: Typed failures preserve the hook output contract

Composition boundaries MUST convert typed expected failures into the adapter's documented output envelope and
diagnostics for the category that produced them, and the migration MUST NOT change the injected block, the dedupe
decisions, or the empty-envelope behavior.

#### Scenario: Session identifier fails validation
- **WHEN** session-identifier parsing returns its typed failure
- **THEN** the adapter emits the injected block for that invocation, skips persistence, and reports the condition only
  on stderr

#### Scenario: State persistence fails
- **WHEN** state reading or writing returns a typed failure
- **THEN** the adapter still emits the rendered block and does not retry inside the same invocation

#### Scenario: Payload cannot be attributed to a session
- **WHEN** the stdin payload fails decoding or its event schema
- **THEN** the adapter emits `{}` and reports nothing on stdout beyond the empty envelope

#### Scenario: Injection completes through either channel
- **WHEN** a hook invocation succeeds, returns a typed failure, or throws an unknown exception
- **THEN** the harness receives a valid JSON envelope, the process exits with status zero, and no temporary file
  remains behind

### Requirement: Hook processes fail open with diagnostics

Each harness process MUST use its documented empty output envelope (`{}`) and a zero exit status when injection is
unnecessary, when an input or payload boundary failure occurs, or when an unknown exception reaches the process edge,
so a disclosure feature can never block or fail the user's agent session. A dedupe or state failure MUST instead emit
the rendered model-context injection block, as specified by the requirement that classifies expected hook failures by
the stage that produced them. stdout MUST carry only the harness envelope; every diagnostic MUST go to stderr.

#### Scenario: Hook is invoked outside a prepared session
- **WHEN** a hook receives input it cannot attribute to a session
- **THEN** it writes `{}` and exits zero

#### Scenario: Hook fails unexpectedly
- **WHEN** the process edge catches an unknown exception
- **THEN** stdout is exactly `{}`, the exit status is zero, and stderr carries the original `Error` message and stack
  with no stdin payload, credential, or other external input

#### Scenario: Hook succeeds with injected context
- **WHEN** injection is required and rendering succeeds
- **THEN** the process writes the harness-specific envelope and exits zero

## MODIFIED Requirements

### Requirement: Error context preserves one origin trace and ordered operation labels

The repository result package MUST define `ErrorContext` with a readonly native `Error` trace and a readonly ordered
string context. It MUST constrain repository-owned `Result` and `ResultAsync` aliases so their failure type extends
`ErrorContext`. The single `createErrorContext` helper MUST preserve the original `Error` by identity, MUST NOT mutate
an existing context, and MUST NOT copy structured recovery fields from a source failure; the result package MUST NOT
add a second helper that carries a lower-layer failure's fields across a boundary.

#### Scenario: Expected failure originates
- **WHEN** repository-owned code creates an expected failure
- **THEN** it creates one native `Error` at that semantic origin and initializes the failure context without sensitive
  or externally supplied values

#### Scenario: Failure is translated across an abstraction boundary
- **WHEN** a caller converts a lower-layer failure into its own package-owned failure variant
- **THEN** it preserves the same trace by identity, explicitly constructs only the upper-layer recovery fields, and
  never spreads the lower-layer failure into the new variant

#### Scenario: Failure is directly propagated
- **WHEN** code returns the same package-owned failure type without changing its abstraction
- **THEN** it propagates that failure unchanged and does not recreate or relabel it

### Requirement: Expected failures use typed results

Repository-owned core and adapter functions MUST represent an expected failure with the repository's constrained
`neverthrow` `Result` or `ResultAsync` alias rather than throwing or rejecting. Every result failure type MUST extend
`ErrorContext`. A caller MUST consume the result before the successful value enters downstream logic, and the result
error type MUST enumerate only the failures that caller can handle.

#### Scenario: Synchronous parser receives invalid input
- **WHEN** hook stdin, a state record, a session identifier, or a harness payload fails its supported validation rules
- **THEN** the owning parser returns a concrete `Err` variant with an origin trace and does not throw that expected
  validation failure

#### Scenario: Asynchronous request control fails
- **WHEN** state reading, state writing, or extension-context access produces a specified failure
- **THEN** the owning operation completes through a concrete `Err` variant with an origin trace rather than using
  promise rejection for that expected outcome

#### Scenario: Caller receives a successful result
- **WHEN** a parser or persistence operation returns `Ok`
- **THEN** the caller propagates only the refined successful value and does not retain the failure union in downstream
  domain logic

### Requirement: Error sum types preserve package ownership

Each expected-failure type MUST be owned by the package that defines the failed operation, MUST use a native
TypeScript string enum as its closed discriminator, and MUST use a discriminated union when variants carry
state-dependent details. Each package MUST choose a discriminator name that expresses its domain rather than
conforming to a global discriminator field. The repository MUST NOT expose a global application error union, use a bare
`Error` as a result error type, or retain raw third-party errors, arbitrary causes, secrets, or unvalidated input in a
failure value.

#### Scenario: Caller needs different recovery behavior
- **WHEN** failures from one package produce different diagnostics, exit behavior, or injection behavior
- **THEN** the owning error union provides distinct variants containing only the structured non-sensitive data required
  for those decisions in addition to `ErrorContext`

#### Scenario: Multiple causes have identical behavior
- **WHEN** several low-level causes intentionally produce the same output envelope and diagnostic classification
- **THEN** the owning package projects them into one semantic failure variant rather than leaking dependency-specific
  error classes

#### Scenario: A global error container is proposed
- **WHEN** an implementation would combine unrelated adapter, core, evaluation, or tooling failures into one
  `AppError`-style type
- **THEN** the implementation retains separate package-local result types and maps them at their nearest composition
  boundaries

### Requirement: Contributor guidance defines the result and exception policy

The repository MUST document the explicit-error policy in `CONTRIBUTING.md` and MUST provide a root `AGENTS.md` that
directs AI contributors to the shared policy. The guidance MUST distinguish expected failures from unknown exceptions,
require the constrained result aliases, narrow package-owned unions, diagnostic `ErrorContext`, and exhaustive
handling, and prohibit unsafe unwrapping and indiscriminate exception conversion.

#### Scenario: Human contributor reviews error guidance
- **WHEN** a contributor reads `CONTRIBUTING.md`
- **THEN** the guide explains when to return `Result` or `ResultAsync`, how to construct and enrich `ErrorContext`,
  when exceptions remain valid, how to adapt third-party exceptions, and how to test every failure variant

#### Scenario: AI contributor enters the repository
- **WHEN** an AI agent reads the root `AGENTS.md`
- **THEN** it is instructed to follow `CONTRIBUTING.md`, avoid global or generic recovery types, preserve unknown
  exceptions, consume results explicitly, preserve origin traces, and add exhaustive error-path tests

#### Scenario: Terminal smoke assertion fails
- **WHEN** a repository script or evaluation assertion has no recovery behavior beyond terminating its command
- **THEN** the guidance permits an exception instead of requiring result plumbing through terminal tooling

## REMOVED Requirements

### Requirement: Foreign exceptions are normalized selectively

### Requirement: Typed failures preserve existing runtime behavior

### Requirement: Result dependency remains portable and verified
