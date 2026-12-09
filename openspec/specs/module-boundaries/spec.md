# module-boundaries Specification

## Purpose
TBD - created by archiving change enforce-package-private-imports. Update Purpose after archive.
## Requirements
### Requirement: Underscore-prefixed modules are package-private

The repository SHALL treat a local module whose filename begins with `_` as private to the directory tree that
contains it. Production code and unit tests inside that tree MAY import the module, while code outside the tree MUST
NOT import or re-export it. Integration test modules beneath the root `tests/` tree are excluded from this rule.

#### Scenario: Package-local code imports a private module
- **WHEN** a source file imports an `_`-prefixed module contained by one of its ancestor directories
- **THEN** `pnpm run lint` accepts the import

#### Scenario: Code outside the owner imports a private module
- **WHEN** production code or a unit test outside the private module's owning directory tree imports that module
- **THEN** `pnpm run lint` fails with a package-boundary diagnostic naming the importing file

#### Scenario: Nested package private module is imported from its parent
- **WHEN** production code or a unit test in a parent directory imports an `_`-prefixed module owned by a nested child
  directory
- **THEN** `pnpm run lint` fails because the parent is outside the nested private boundary

### Requirement: Private boundaries cover imports and re-exports

For every file subject to package-boundary enforcement, the architecture gate MUST inspect each statically known local
module source used by a value import, type-only import, sourced re-export, TypeScript import type, or literal dynamic
import, and a re-export MUST NOT expose a private module outside its owning tree.

#### Scenario: Type-only import crosses a private boundary
- **WHEN** production code or a unit test outside the owning tree uses `import type` for an `_`-prefixed module
- **THEN** `pnpm run lint` fails with the same package-boundary diagnostic as a value import

#### Scenario: Named re-export exposes a private module
- **WHEN** production code or a unit test outside the owning tree uses `export { ... } from` with an `_`-prefixed
  module
- **THEN** `pnpm run lint` fails instead of exposing the private declaration

#### Scenario: Wildcard re-export exposes a private module
- **WHEN** production code or a unit test outside the owning tree uses `export * from` with an `_`-prefixed module
- **THEN** `pnpm run lint` fails instead of exposing the private module

#### Scenario: Literal dynamic import crosses a private boundary
- **WHEN** production code or a unit test outside the owning tree dynamically imports an `_`-prefixed local module with
  a string literal
- **THEN** `pnpm run lint` fails with a package-boundary diagnostic

### Requirement: Unit tests preserve package ownership and integration tests are excluded

Unit tests colocated with source packages beneath `src/` MUST follow the same package-private ownership rule as
production code, and modules beneath the root `tests/` tree MUST be excluded from package-private enforcement.

#### Scenario: Colocated unit test imports a private module
- **WHEN** a unit test within a package imports an `_`-prefixed module owned by that package
- **THEN** `pnpm run lint` accepts the import

#### Scenario: Unit test reaches into another package
- **WHEN** a unit test imports an `_`-prefixed module outside the test's containing package
- **THEN** `pnpm run lint` fails with a package-boundary diagnostic

#### Scenario: Integration test imports a private module
- **WHEN** a `*.test.ts` file beneath the root `tests/` tree imports an `_`-prefixed module
- **THEN** the package-private rule does not report that import

#### Scenario: Source-colocated unit test imports another package's private module
- **WHEN** a `*.test.ts` file beneath `src/` imports an `_`-prefixed module outside the test's containing package
- **THEN** `pnpm run lint` fails instead of treating the filename as an integration-test exemption

### Requirement: Boundary enforcement is repository-native and I/O-free

The repository MUST enforce module and type policies with the committed architecture gate — a TypeScript program
executed through the pinned `tsx` loader inside `pnpm run lint` — MUST NOT add a second lint toolchain for those rules,
and the gate MUST reach its verdict from source text and the TypeScript syntax tree without network, process, or
database access. Biome covers formatting and single-node rules; the gate covers every rule that depends on the
importing file's location, an enclosing expression, or a type relation.

#### Scenario: Contributor runs repository validation
- **WHEN** a contributor runs `pnpm run lint`
- **THEN** Biome formatting and style rules run first and the architecture gate reports boundary and type-policy
  violations with a file and line

#### Scenario: Architecture gate tests run
- **WHEN** the architecture gate unit tests execute
- **THEN** accepted and rejected fixtures are evaluated in memory without reading the working tree or performing I/O

#### Scenario: External dependency is imported
- **WHEN** code imports a bare package specifier or a `node:` built-in
- **THEN** the private-module rule ignores that source because it is not a repository module

