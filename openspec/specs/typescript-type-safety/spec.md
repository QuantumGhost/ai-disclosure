# typescript-type-safety Specification

## Purpose
TBD - created by archiving change enforce-typescript-type-safety. Update Purpose after archive.
## Requirements
### Requirement: Contribution guidance defines the TypeScript type-safety policy
The repository MUST document a contributor-facing TypeScript policy that prohibits the `any` and `object` types, prohibits assertion-based escapes from type checking, and restricts `unknown` to immediately validated external-system boundaries.

#### Scenario: Contributor reviews the type policy
- **WHEN** a human or AI contributor reads `CONTRIBUTING.md`
- **THEN** the guide states the prohibited constructs, the external-boundary rule for `unknown`, the Zod validation requirement, and the preferred typed alternatives

#### Scenario: Const assertion preserves literal information
- **WHEN** code uses `as const` only to preserve literal types
- **THEN** the policy and lint configuration allow the const assertion

#### Scenario: Runtime object validation is used
- **WHEN** code uses `z.object(...)` or a runtime `typeof value === "object"` guard
- **THEN** the policy does not treat that runtime validation as use of the prohibited TypeScript `object` type

### Requirement: Deno lint enforces prohibited broad types and assertions
The repository MUST provide a Deno-native lint command that rejects explicit `any`, the TypeScript `object` type, unsafe `as Type` assertions, angle-bracket type assertions, non-null assertions, and attempts to suppress the repository type-safety rules.

#### Scenario: Explicit any is introduced
- **WHEN** a TypeScript source, test, smoke utility, or lint fixture declares an explicit `any` type
- **THEN** `deno task lint` fails with a type-safety diagnostic

#### Scenario: Object type is introduced
- **WHEN** a TypeScript declaration uses the lowercase `object` type
- **THEN** `deno task lint` fails while continuing to permit `z.object(...)` and runtime object checks

#### Scenario: Unsafe assertion is introduced
- **WHEN** code uses `value as SomeType`, an angle-bracket assertion, or a non-null assertion to override inferred types
- **THEN** `deno task lint` fails and directs the contributor toward validation, narrowing, `satisfies`, or an explicit typed construction

#### Scenario: Type-safety rule is ignored
- **WHEN** code attempts to suppress a repository type-safety diagnostic with a Deno lint-ignore comment or a TypeScript checker-ignore comment
- **THEN** `deno task lint` fails instead of accepting the suppression

### Requirement: Unknown values are validated at external boundaries
The repository MUST permit the TypeScript `unknown` type only for values received directly from an external system. The value MUST be passed immediately to a specific Zod schema, and only the schema's concrete output MAY be propagated into application, smoke, or test logic.

#### Scenario: External input is accepted
- **WHEN** an HTTP response, JSON document, MCP metadata value, runtime binding, third-party callback value, or other external input enters the repository
- **THEN** its first semantic use is a Zod `parse` or `safeParse` operation whose output has a specific structure

#### Scenario: Unknown reaches internal code
- **WHEN** `unknown` appears in an internal model property, return type, exported interface, reusable type alias, type assertion, or unvalidated generic container
- **THEN** `deno task lint` fails because the value has crossed the external boundary without conversion

#### Scenario: Broad Zod unknown schema is introduced
- **WHEN** code uses `z.unknown()` to retain arbitrary data instead of defining and projecting a specific external shape
- **THEN** `deno task lint` fails and requires a concrete schema with unwanted fields discarded at the boundary

#### Scenario: Opaque external control value is received
- **WHEN** a platform API supplies an opaque value that is not application data, such as an abort reason or execution context
- **THEN** the boundary adapter normalizes it to a concrete local type or defines a minimal structural interface before propagation

### Requirement: Decoded JSON is not exposed as implicit any
The repository MUST validate every `JSON.parse()` and `Response.json()` result with a specific Zod schema before property access, cross-function propagation, or assertion.

#### Scenario: JSON text is decoded
- **WHEN** code calls `JSON.parse()` on external or fixture-controlled text
- **THEN** the decoded value is directly consumed by a specific Zod schema before any field is read

#### Scenario: HTTP JSON response is decoded
- **WHEN** code awaits `Response.json()`
- **THEN** a specific response schema validates the result before test or application code accesses nested fields

#### Scenario: Constructed internal payload is returned
- **WHEN** a helper constructs a repository-owned JSON-RPC request or response object
- **THEN** the helper retains an inferred or named concrete return type rather than widening the value to `unknown`

### Requirement: Type-safety enforcement covers the complete repository workflow
The lint policy MUST cover production modules, tests, smoke utilities, runtime adapters, and repository-local lint plugin code, and the documented validation workflow MUST include the lint command.

#### Scenario: Contributor runs repository validation
- **WHEN** a contributor follows the validation commands in `CONTRIBUTING.md`
- **THEN** the workflow runs formatting, Deno lint, Deno type checking, and the relevant Deno tests

#### Scenario: Repository-local lint rules are tested
- **WHEN** the custom Deno lint plugin test suite runs
- **THEN** it verifies accepted and rejected fixtures through `Deno.lint.runPlugin` without filesystem, process, network, or database I/O

#### Scenario: Existing runtime behavior is compared after migration
- **WHEN** the type-safety refactor completes
- **THEN** existing MCP, hosted, model-context, smoke, concurrency, cancellation, and deployment behavior remains unchanged while all committed TypeScript passes `deno task lint`

### Requirement: Closed string domains use native TypeScript enums

Every closed set of string-valued domain states MUST be represented by a native TypeScript string enum. The enum
MUST be the single source of its wire values, boundary schemas MUST derive from it with `z.nativeEnum(...)`, and
internal code MUST construct, compare, and switch on enum members rather than raw domain strings.

#### Scenario: Closed domain enters through an external boundary

- **WHEN** an external string represents a model-context status, process mode, telemetry outcome, smoke scenario, or
  another closed repository domain
- **THEN** a schema derived from the owning native enum parses the value before it enters internal logic

#### Scenario: Internal code selects a domain state

- **WHEN** application, smoke, or test code constructs or compares a value from a closed domain
- **THEN** it uses the owning enum member rather than a duplicated raw string literal

#### Scenario: Equal strings represent different concepts

- **WHEN** two closed domains currently contain the same textual wire values but have independent semantics
- **THEN** each domain retains its own enum instead of sharing one definition based only on text

### Requirement: State-dependent data excludes invalid combinations

Data whose valid fields depend on a state discriminator MUST use a discriminated union or separate state-specific
types. A boundary parser MUST return the refined union so downstream code can rely on its established invariants
without unrelated nullable fields or optional-property combinations.

#### Scenario: Known model context is constructed

- **WHEN** model and reasoning-level values are both available
- **THEN** the parser returns the known state with non-null values and without an unavailable-state reason

#### Scenario: Model context has unknown reasoning

- **WHEN** a model is available but no reasoning level is supplied
- **THEN** the parser returns the unknown-reasoning state with a non-null model, null reasoning level, and an explicit
  reason

#### Scenario: Model context is unavailable

- **WHEN** no recognized model value is available
- **THEN** the parser returns the unavailable state with null model and reasoning-level values plus an explicit reason

#### Scenario: Invalid state combination is parsed

- **WHEN** data claims a known status while omitting its model or reasoning level, or combines another discriminator
  with fields belonging to a different state
- **THEN** the concrete boundary schema rejects the value

### Requirement: Semantic literals and schemas have one owner

A protocol, configuration, or domain literal that represents one shared semantic decision in multiple modules MUST
have one named definition in the package that owns the decision. An authoritative domain schema MUST be reused by
consumers instead of being independently reconstructed with equivalent fields or literals.

#### Scenario: Smoke tooling parses a model-context response

- **WHEN** smoke or test code validates the MCP model-context result
- **THEN** it imports the authoritative model-context schema rather than defining a parallel status and field schema

#### Scenario: Multiple packages reference an MCP protocol name

- **WHEN** runtime, smoke, or tests require the same tool name, resource URI, or request-metadata key
- **THEN** they import the definition from the package that owns that protocol decision

#### Scenario: Identical text has independent meaning

- **WHEN** two literals have the same text but encode unrelated decisions that may evolve independently
- **THEN** they may remain separate because semantic ownership rather than textual equality determines reuse

### Requirement: Declarations expose only required visibility

Types, functions, classes, constants, and schemas MUST remain module-local unless another module has a concrete need
to import them. Declarations exported solely for package-local testing MUST remain in package-private modules and
MUST NOT be re-exported through a package public entry module.

#### Scenario: Declaration has no external-module caller

- **WHEN** the final import graph shows that a declaration is used only within its defining module
- **THEN** the declaration is not exported

#### Scenario: Package-local test requires a declaration

- **WHEN** a colocated unit test needs direct access to a private implementation seam
- **THEN** the declaration may be exported from an `_` module without becoming part of the package public interface

#### Scenario: Another package requires behavior

- **WHEN** a concrete cross-package caller needs a declaration as part of the owning package's stable contract
- **THEN** an explicit public entry module exports the narrow declaration required by that caller
