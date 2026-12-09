## ADDED Requirements

### Requirement: Repository lint and type gates enforce prohibited constructs

The repository MUST provide a validation command that rejects explicit `any`, the TypeScript `object` type, `as Type`
assertions other than `as const`, angle-bracket assertions, non-null assertions, `@ts-ignore` and `@ts-expect-error`
comments, and any attempt to suppress the repository type-safety or boundary diagnostics. The command MUST be split into
two stages with no gap and no overlap: Biome rejects explicit `any`, non-null assertions, `@ts-ignore`, and formatting
violations, while the repository architecture gate rejects the lowercase `object` type, `as Type` and angle-bracket
assertions, `@ts-expect-error`, every `biome-ignore` suppression, and any suppressed repository diagnostic.

#### Scenario: Explicit any is introduced
- **WHEN** a source, test, script, or fixture declares an explicit `any` type
- **THEN** `pnpm run lint` fails with a type-safety diagnostic naming the file and line

#### Scenario: Object type is introduced
- **WHEN** a declaration uses the lowercase `object` type
- **THEN** the architecture gate fails the lint command while continuing to permit `z.object(...)` and runtime
  `typeof value === "object"` checks

#### Scenario: Unsafe assertion is introduced
- **WHEN** code uses `value as SomeType`, an angle-bracket assertion, or a non-null assertion to override inferred
  types
- **THEN** `pnpm run lint` fails and directs the contributor toward schema validation, control-flow narrowing,
  `satisfies`, or explicit typed construction

#### Scenario: Diagnostic is suppressed
- **WHEN** code suppresses a type-safety diagnostic with a TypeScript checker comment or a `biome-ignore` directive
- **THEN** the architecture gate fails the lint command instead of accepting the suppression

### Requirement: Semantic literals and schemas have a single owning module

A literal or schema that represents one shared semantic decision MUST have exactly one definition in the module that
owns that decision, and consumers MUST import it instead of restating equivalent literals or fields.

#### Scenario: Evaluation tooling reads injected context
- **WHEN** the grader or a runner needs the injection tag or the disclosure labels
- **THEN** it imports the definition from the owning module instead of repeating the string

#### Scenario: Multiple adapters reference one literal
- **WHEN** two adapters need the same section key, tag, or state name
- **THEN** both import the single definition that owns it

#### Scenario: Identical text has independent meaning
- **WHEN** two literals share text but encode unrelated decisions
- **THEN** they may remain separate because semantic ownership rather than textual equality determines reuse

## MODIFIED Requirements

### Requirement: Contribution guidance defines the TypeScript type-safety policy

The repository MUST document a contributor-facing TypeScript policy that prohibits the `any` and `object` types,
prohibits assertion-based escapes from type checking, and restricts `unknown` to immediately validated external
boundaries.

#### Scenario: Contributor reviews the type policy
- **WHEN** a human or AI contributor reads `CONTRIBUTING.md`
- **THEN** the guide states the prohibited constructs, the external-boundary rule for `unknown`, the schema validation
  requirement, and the preferred typed alternatives

#### Scenario: Const assertion preserves literal information
- **WHEN** code uses `as const` only to preserve literal types
- **THEN** the policy and lint configuration allow the const assertion

#### Scenario: Runtime object validation is used
- **WHEN** code uses `z.object(...)` or a runtime `typeof value === "object"` guard
- **THEN** the policy does not treat that runtime validation as use of the prohibited TypeScript `object` type

### Requirement: Unknown values are validated at external boundaries

The repository MUST permit the TypeScript `unknown` type only for a value received directly from an external system,
and that value MUST be passed immediately to a specific schema whose concrete output is the only thing propagated into
application, script, or test logic.

#### Scenario: External input is accepted
- **WHEN** hook stdin, a decoded JSON document, a harness event payload, or another external input enters the repository
- **THEN** its first semantic use is a schema `parse` or `safeParse` operation whose output has a specific structure

#### Scenario: Unknown reaches internal code
- **WHEN** `unknown` appears in an internal model property, return type, exported interface, reusable type alias, or
  unvalidated generic container
- **THEN** `pnpm run lint` fails because the value has crossed the external boundary without conversion

#### Scenario: Broad Zod unknown schema is introduced
- **WHEN** code uses `z.unknown()` to retain arbitrary data instead of defining and projecting a specific external
  shape
- **THEN** `pnpm run lint` fails and requires a concrete schema with unwanted fields discarded at the boundary

#### Scenario: Opaque external control value is received
- **WHEN** a platform API supplies an opaque value that is not application data, such as an abort reason or an extension
  context handle
- **THEN** the adapter normalizes it to a concrete local type or defines a minimal structural interface before
  propagation

### Requirement: Decoded JSON is not exposed as implicit any

The repository MUST validate every `JSON.parse()` result and every other decoded text payload with a specific schema
before property access, cross-function propagation, or assertion.

#### Scenario: Typed helper validates decoded JSON
- **WHEN** a `parseJson*(text, schema)` helper passes the decoded value to the schema parameter immediately
- **THEN** the architecture gate accepts the helper while still rejecting a raw unvalidated `JSON.parse()` result

#### Scenario: JSON text is decoded
- **WHEN** code calls `JSON.parse()` on hook stdin, state files, fixtures, or harness output
- **THEN** the decoded value is directly consumed by a specific schema before any field is read

#### Scenario: HTTP JSON response is decoded
- **WHEN** code awaits a JSON response body or reads a subprocess JSON stream
- **THEN** a specific response schema validates the result before application, script, or test code accesses nested
  fields

#### Scenario: Constructed internal payload is returned
- **WHEN** a helper constructs a repository-owned JSON envelope or injection block
- **THEN** the helper retains an inferred or named concrete return type rather than widening the value to `unknown`

### Requirement: Type-safety enforcement covers the complete repository workflow

The lint and type gates MUST cover production modules, tests, scripts, bundles' adapter sources, and the architecture
gate itself, and the documented validation workflow MUST include them.

#### Scenario: Contributor runs repository validation
- **WHEN** a contributor follows the validation commands in `CONTRIBUTING.md`
- **THEN** the workflow runs Biome formatting checks, Biome lint, the architecture gate, and a full TypeScript type
  check

#### Scenario: Repository-local lint rules are tested
- **WHEN** the architecture gate test suite runs
- **THEN** it verifies accepted and rejected fixtures in memory without filesystem, process, network, or database I/O

#### Scenario: Existing runtime behavior is compared after migration
- **WHEN** the type-safety migration completes
- **THEN** hook injection, dedupe, envelope, and disclosure behavior remain unchanged while every committed TypeScript
  file passes `pnpm run lint`

### Requirement: Closed string domains use native TypeScript enums

Every closed set of string-valued domain states MUST be represented by a native TypeScript string enum, the enum MUST
be the single source of its wire values, boundary schemas MUST derive from it with `z.enum(EnumObject)` through the
`zod/mini` entry point of the pinned Zod major, and internal code MUST construct, compare, and switch on enum members.

#### Scenario: Closed domain enters through an external boundary
- **WHEN** an external string represents a model-context state, an availability reason, a hook event name, an
  evaluation outcome, or another closed repository domain
- **THEN** a schema derived from the owning native enum parses the value before it enters internal logic

#### Scenario: Internal code selects a domain state
- **WHEN** application, script, or test code constructs or compares a value from a closed domain
- **THEN** it uses the owning enum member rather than a duplicated raw string literal

#### Scenario: Equal strings represent different concepts
- **WHEN** two closed domains currently contain the same textual wire values but have independent semantics
- **THEN** each domain retains its own enum instead of sharing one definition based only on text

### Requirement: State-dependent data excludes invalid combinations

Data whose valid fields depend on a state discriminator MUST use a discriminated union or separate state-specific
types, and a boundary parser MUST return the refined union so downstream code can rely on its invariants without
nullable fields or optional-property combinations.

#### Scenario: Known model context is constructed
- **WHEN** model and reasoning-level values are both available
- **THEN** the parser returns the known state with non-null values and without an unavailable reason

#### Scenario: Model context has unknown reasoning
- **WHEN** a model is available but no reasoning level is supplied
- **THEN** the parser returns the `unknown_reasoning` state with a non-null model, a `null` reasoning level, and an
  explicit reason

#### Scenario: Model context is unavailable
- **WHEN** no explicit single model value is available
- **THEN** the parser returns the unavailable state with null model and reasoning-level values plus an explicit reason

#### Scenario: Invalid state combination is parsed
- **WHEN** a caller tries to build a context whose fields do not belong to its state
- **THEN** the type system rejects it, because the normalizer is the only constructor and each variant names exactly
  its own non-nullable fields

### Requirement: Declarations expose only required visibility

Types, functions, classes, constants, and schemas MUST remain module-local unless another module has a concrete need to
import them, and declarations exported solely for package-local testing MUST remain in package-private modules without
being re-exported outside the package.

#### Scenario: Declaration has no external-module caller
- **WHEN** the final import graph shows that a declaration is used only within its defining module
- **THEN** the declaration is not exported

#### Scenario: Package-local test requires a declaration
- **WHEN** a colocated unit test needs direct access to a private implementation seam
- **THEN** the declaration may be exported from an `_` module without becoming part of the package public interface

#### Scenario: Another package requires behavior
- **WHEN** a concrete cross-package caller needs a declaration as part of the owning package's stable contract
- **THEN** the owning module exports only the narrow declaration required by that caller

## REMOVED Requirements

### Requirement: Deno lint enforces prohibited broad types and assertions

### Requirement: Semantic literals and schemas have one owner
