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
