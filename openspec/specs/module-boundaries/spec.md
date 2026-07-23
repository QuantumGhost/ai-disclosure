# module-boundaries Specification

## Purpose
TBD - created by archiving change enforce-package-private-imports. Update Purpose after archive.
## Requirements
### Requirement: Underscore-prefixed modules are package-private
The repository SHALL treat a local module whose filename begins with `_` as private to the directory that contains
the module. Production code and unit tests within that directory tree MAY import the module, while production code
and unit tests outside that directory tree MUST NOT import or re-export it. Integration test modules beneath the root
`tests/` tree are excluded from this boundary rule.

#### Scenario: Package-local code imports a private module
- **WHEN** a source file imports an `_`-prefixed module contained by one of its ancestor directories
- **THEN** `deno task lint` accepts the import

#### Scenario: Code outside the owner imports a private module
- **WHEN** production code or a unit test outside the private module's owning directory tree imports that module
- **THEN** `deno task lint` fails with a package-boundary diagnostic

#### Scenario: Nested package private module is imported from its parent
- **WHEN** production code or a unit test in a parent directory imports an `_`-prefixed module owned by a nested child
  directory
- **THEN** `deno task lint` fails because the parent is outside the nested private boundary

### Requirement: Private boundaries cover imports and re-exports
For every file subject to package-boundary enforcement, the lint rule MUST inspect each statically known local module
source used by a value import, type-only import, sourced re-export, TypeScript import type, or literal dynamic import.
A re-export MUST NOT expose a private module outside its owning package.

#### Scenario: Type-only import crosses a private boundary
- **WHEN** production code or a unit test outside the owning package uses `import type` or a TypeScript import type for
  an `_`-prefixed module
- **THEN** `deno task lint` fails with the same package-boundary diagnostic as a value import

#### Scenario: Named re-export exposes a private module
- **WHEN** production code or a unit test outside the owning package uses `export { ... } from` with an
  `_`-prefixed module
- **THEN** `deno task lint` fails instead of exposing the private declaration

#### Scenario: Wildcard re-export exposes a private module
- **WHEN** production code or a unit test outside the owning package uses `export * from` with an `_`-prefixed module
- **THEN** `deno task lint` fails instead of exposing the private module

#### Scenario: Literal dynamic import crosses a private boundary
- **WHEN** production code or a unit test outside the owning package dynamically imports an `_`-prefixed local module
  with a string literal
- **THEN** `deno task lint` fails with a package-boundary diagnostic

### Requirement: Unit tests preserve package ownership and integration tests are excluded
Unit tests colocated with source packages beneath `src/` MUST follow the same package-private ownership rule as
production code. Test modules beneath the root `tests/` tree MUST be excluded from package-private import enforcement
until a separate dependency policy defines which packages each integration test directly tests. The `*.test.ts`
filename suffix alone MUST NOT determine whether a test is excluded.

#### Scenario: Colocated unit test imports a private module
- **WHEN** a unit test within a package imports an `_`-prefixed module owned by that package
- **THEN** `deno task lint` accepts the import

#### Scenario: Unit test reaches into another package
- **WHEN** a unit test imports an `_`-prefixed module outside the test's containing package
- **THEN** `deno task lint` fails with a package-boundary diagnostic

#### Scenario: Integration test imports a private module
- **WHEN** a `*.test.ts` file beneath the root `tests/` tree imports or re-exports an `_`-prefixed module
- **THEN** the package-private import rule does not report that import or re-export

#### Scenario: Source-colocated unit test imports another package's private module
- **WHEN** a `*.test.ts` file beneath `src/` imports an `_`-prefixed module outside the test's containing package
- **THEN** `deno task lint` fails with a package-boundary diagnostic instead of treating the filename as an integration
  test exemption

### Requirement: Boundary enforcement remains Deno-native and syntax-local
The repository MUST implement package-private import enforcement in the existing Deno lint plugin without adding a
second lint toolchain. The rule MUST operate without filesystem, process, network, or database I/O and MUST cover its
accepted and rejected behavior through in-memory plugin fixtures.

#### Scenario: Contributor runs repository lint
- **WHEN** a contributor runs `deno task lint`
- **THEN** package-private import and re-export violations are reported with the existing repository lint workflow

#### Scenario: Plugin unit tests run
- **WHEN** the repository-local lint plugin unit tests execute through `Deno.lint.runPlugin`
- **THEN** the package-boundary cases are verified using fixture filenames and source text without performing I/O

#### Scenario: External dependency is imported
- **WHEN** code imports a bare, `npm:`, `jsr:`, or HTTP(S) dependency
- **THEN** the package-private module rule ignores that source because it is not a relative repository module
