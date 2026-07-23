## ADDED Requirements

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
