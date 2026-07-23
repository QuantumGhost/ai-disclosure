## ADDED Requirements

### Requirement: Underscore-prefixed modules are package-private
The repository SHALL treat a local module whose filename begins with `_` as private to the directory that contains
the module. Code within that directory tree MAY import the module, while code outside that directory tree MUST NOT
import or re-export it.

#### Scenario: Package-local code imports a private module
- **WHEN** a source file imports an `_`-prefixed module contained by one of its ancestor directories
- **THEN** `deno task lint` accepts the import

#### Scenario: Code outside the owner imports a private module
- **WHEN** a source file outside the private module's owning directory tree imports that module
- **THEN** `deno task lint` fails with a package-boundary diagnostic

#### Scenario: Nested package private module is imported from its parent
- **WHEN** code in a parent directory imports an `_`-prefixed module owned by a nested child directory
- **THEN** `deno task lint` fails because the parent is outside the nested private boundary

### Requirement: Private boundaries cover imports and re-exports
The package-boundary lint rule MUST inspect every statically known local module source used by a value import,
type-only import, sourced re-export, TypeScript import type, or literal dynamic import. A re-export MUST NOT expose a
private module outside its owning package.

#### Scenario: Type-only import crosses a private boundary
- **WHEN** code outside the owning package uses `import type` or a TypeScript import type for an `_`-prefixed module
- **THEN** `deno task lint` fails with the same package-boundary diagnostic as a value import

#### Scenario: Named re-export exposes a private module
- **WHEN** code outside the owning package uses `export { ... } from` with an `_`-prefixed module
- **THEN** `deno task lint` fails instead of exposing the private declaration

#### Scenario: Wildcard re-export exposes a private module
- **WHEN** code outside the owning package uses `export * from` with an `_`-prefixed module
- **THEN** `deno task lint` fails instead of exposing the private module

#### Scenario: Literal dynamic import crosses a private boundary
- **WHEN** code outside the owning package dynamically imports an `_`-prefixed local module with a string literal
- **THEN** `deno task lint` fails with a package-boundary diagnostic

### Requirement: Tests preserve package ownership
Unit and integration tests MAY import private modules belonging to the package that contains the test. A test MUST
NOT use its test classification to import a private module owned by an unrelated package.

#### Scenario: Colocated unit test imports a private module
- **WHEN** a unit test within a package imports an `_`-prefixed module owned by that package
- **THEN** `deno task lint` accepts the import

#### Scenario: Colocated integration test imports a private module
- **WHEN** an integration test within a package imports an `_`-prefixed module owned by that package
- **THEN** `deno task lint` accepts the import

#### Scenario: Integration test reaches into another package
- **WHEN** an integration test imports an `_`-prefixed module outside the test's containing package
- **THEN** `deno task lint` fails without granting a blanket integration-test exception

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
