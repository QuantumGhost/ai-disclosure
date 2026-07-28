# source-package-architecture Specification

## Purpose
TBD - created by archiving change restructure-source-packages. Update Purpose after archive.
## Requirements
### Requirement: Source packages have explicit ownership and public entry modules

The repository MUST organize implementation under purpose-specific source packages with documented ownership. Code
outside a package MUST import that package through an explicit public entry module, while implementation modules not
needed by an external caller MUST remain package-private.

#### Scenario: Cross-package production dependency is added

- **WHEN** production code in one source package requires behavior owned by another package
- **THEN** it imports an explicit public entry module rather than the owning package's private implementation module

#### Scenario: Package implementation detail is added

- **WHEN** a module is needed only within its owning package or by that package's associated tests
- **THEN** the module uses the package-private naming convention and is not re-exported through a public entry module

#### Scenario: Platform-specific public graphs differ

- **WHEN** one package supports separate Deno and Cloudflare static dependency graphs
- **THEN** it may expose separate public platform entry modules instead of a barrel that combines incompatible graphs

### Requirement: Portable packages exclude runtime-specific capabilities

The model-context domain and MCP application packages MUST remain compatible with every supported runtime and MUST
NOT read Deno environment variables, access the filesystem, manage processes or signals, or start listeners. Concrete
runtime capabilities MUST be supplied by explicit process, Deno, or Cloudflare adapters.

#### Scenario: Model context is resolved for local stdio

- **WHEN** local stdio mode uses file or environment fallback context
- **THEN** a process adapter performs the Deno-specific access and supplies the normalized resolver to the MCP package

#### Scenario: Hosted request is handled

- **WHEN** Deno Deploy or Cloudflare Workers processes an MCP request
- **THEN** the shared model-context and MCP packages execute without importing local filesystem or process adapters

#### Scenario: Cloudflare Worker is bundled

- **WHEN** the Cloudflare public entry module is bundled
- **THEN** its static dependency graph excludes local stdio, process lifecycle, filesystem, and Node-only modules

### Requirement: Package dependencies follow the documented direction

The result package MUST have no repository package dependency and MAY be imported by every package that defines or
consumes an expected failure. The model-context package MUST otherwise have no repository package dependency. The
MCP package MAY depend on model-context; the hosted package MAY depend on MCP and model-context; and the process
package MAY depend on hosted, MCP, and model-context. Runtime packages MUST NOT depend on deployment, smoke, or lint
tooling packages.

#### Scenario: Expected failure package is inspected

- **WHEN** a runtime or deployment package defines or consumes a repository-owned result failure
- **THEN** it imports the constrained result contract through the result package's public entry module

#### Scenario: Lower-level package is inspected

- **WHEN** imports from the result, model-context, or MCP package are reviewed
- **THEN** they do not reference a higher-level runtime adapter or repository tooling package

#### Scenario: Runtime package uses tooling code

- **WHEN** a hosted, MCP, model-context, process, or result module attempts to import deployment, smoke, or lint
  tooling
- **THEN** repository architecture validation rejects the dependency direction

#### Scenario: Tooling exercises runtime behavior

- **WHEN** deployment or smoke tooling needs runtime-owned behavior
- **THEN** it consumes an explicit public runtime package interface without becoming a dependency of runtime code

### Requirement: Tests respect package ownership

Unit tests MUST remain colocated with their owning source package and MAY import that package's private modules.
Source-mirrored integration tests MAY import private modules only from the single package they directly test, while
cross-cutting integration tests MUST use public package modules or root runtime entrypoints.

#### Scenario: Colocated unit test covers a private helper

- **WHEN** a unit test verifies behavior implemented by a private module in the same package
- **THEN** the test may import that private module without widening the package public interface

#### Scenario: Source-mirrored integration test covers one package

- **WHEN** an integration test beneath `tests/` directly targets one mirrored source package
- **THEN** it may import private modules only from that associated package

#### Scenario: Cross-cutting integration test spans packages

- **WHEN** an integration test verifies an entrypoint, deployment, packaging, or multi-package workflow
- **THEN** it imports public package modules or root runtime entrypoints rather than private implementation modules

### Requirement: Architecture documentation matches the source graph

`ARCHITECTURE.md` MUST describe the source package responsibilities, public entry modules, portable boundaries, and
allowed dependency direction represented by the committed imports.

#### Scenario: Package migration is completed

- **WHEN** source files and imports have been relocated to the target packages
- **THEN** the architecture document names the final packages and dependency direction without referring to obsolete
  module paths or ownership
