## ADDED Requirements

### Requirement: Source tree is organized into owned packages with direct module imports

The repository SHALL organize implementation under `src/result/`, `src/core/`, `src/adapters/`, and `src/eval/`, each
owning one purpose. Production code MUST import the specific module that owns the behavior it needs instead of a
package-wide barrel, so a bundle pulls only the modules its entry point reaches. Entry points remain one per harness
(`src/adapters/codex/cli.ts`, `src/adapters/antigravity/cli.ts`, `src/adapters/pi/extension.ts`) so a bundle never pulls
a sibling harness.

#### Scenario: Cross-package dependency is added
- **WHEN** production code in one package needs behavior owned by another package
- **THEN** it imports the owning module directly rather than a barrel that re-exports the whole package

#### Scenario: Package implementation detail is added
- **WHEN** a module is needed only inside its owning package or by that package's colocated tests
- **THEN** it uses the package-private naming convention and is not re-exported outside the package

#### Scenario: Adapter package is consumed
- **WHEN** a build target or an evaluation needs adapter behavior
- **THEN** it imports the single per-harness entry module for that harness and never a barrel that would bundle every
  harness into one artifact

#### Scenario: Distribution bundle graph is inspected
- **WHEN** a committed harness bundle is built from its adapter entry
- **THEN** the bundle contains only the modules that entry reaches, and never evaluation code or an unused sibling
  harness

#### Scenario: Pi bundle is inspected
- **WHEN** the Pi extension bundle is built
- **THEN** it contains no dedupe store, no `zod`, and no `neverthrow` code, because the extension imports only the model
  context and injection renderer

### Requirement: Portable core excludes runtime and harness capabilities

`src/result/` and `src/core/` MUST remain free of filesystem, process, environment, and harness-specific access, and
MUST receive every such capability through an explicit parameter or an interface defined by the core and implemented
by an adapter. The core MUST NOT create, resolve, read, or write a state path itself.

#### Scenario: Core renders context for a hook
- **WHEN** an adapter renders injected context
- **THEN** the pure renderer receives a normalized context and returns a string without reading any ambient state

#### Scenario: Core needs dedupe state
- **WHEN** the core must read or write dedupe state
- **THEN** it calls the `DedupeStore` port it defines and receives an implementation from the adapter, performing no
  filesystem access and no environment lookup of its own

#### Scenario: Core is imported by a test
- **WHEN** a colocated unit test exercises the core
- **THEN** it runs with in-memory values, including an in-memory store double, and no filesystem, process, or network
  access

#### Scenario: Core imports a Node built-in
- **WHEN** a `src/core/` or `src/result/` module imports a `node:` built-in or reads an environment variable
- **THEN** the architecture gate fails and names the file, because that capability belongs in an adapter

### Requirement: Package dependency direction is declared and enforced

`src/result/` MUST have no repository dependency and MAY be imported by every package; `src/core/` MAY depend only on
`src/result/`; `src/adapters/` MAY depend on `src/core/` and `src/result/`; `src/eval/` MAY depend on every package
but MUST NOT be imported by any of them; and no production package MUST depend on test or tooling code.

#### Scenario: Lower-level package is inspected
- **WHEN** imports from `src/result/` or `src/core/` are reviewed
- **THEN** they reference no adapter, evaluation, script, or test module

#### Scenario: Production package imports evaluation code
- **WHEN** a core, adapter, or result module imports `src/eval/`
- **THEN** the architecture gate fails and identifies the dependency direction violation

#### Scenario: Evaluation imports production behavior
- **WHEN** the evaluation needs to render context or grade text
- **THEN** it imports the owning modules of the packages it exercises

### Requirement: Adapter packages own harness-specific input and output

Each adapter MUST own the stdin boundary schema, the harness output envelope, and the state-directory resolution for
exactly one harness, MUST reuse the shared core rather than implementing its own normalization, rendering, or dedupe
logic, and MUST contain every filesystem or environment capability the pipeline needs. The atomic file persistence of
the dedupe store MUST live in the adapter tree, shared by the adapters that need it through one package-private
`_`-prefixed module.

#### Scenario: Codex payload shape changes
- **WHEN** Codex changes an event payload field
- **THEN** only the Codex adapter's boundary schema and its tests change

#### Scenario: Shared rendering changes
- **WHEN** the injected block format changes
- **THEN** every adapter produces the new format because the format is owned by the core

#### Scenario: Adapter duplicates core behavior
- **WHEN** an adapter implements its own state comparison or block rendering
- **THEN** review rejects the duplication and the adapter is reduced to boundary and envelope work

#### Scenario: Dedupe store is exercised against a real filesystem
- **WHEN** atomic write, rename, or directory fallback behavior is verified
- **THEN** the test lives under the root `tests/` integration tree, because it performs filesystem I/O

### Requirement: Tests respect package ownership boundaries

Unit tests MUST remain colocated with the package they exercise and MAY import that package's private modules, while
integration tests under the root `tests/` tree MAY import private modules only from the single package they directly
test and MUST import the owning public module otherwise.

#### Scenario: Colocated unit test covers a private helper
- **WHEN** a unit test verifies a package-private module
- **THEN** it imports that module directly without widening the package interface

#### Scenario: Source-mirrored integration test covers one package
- **WHEN** an integration test beneath `tests/` targets one mirrored package
- **THEN** it may import private modules from that package only

#### Scenario: Cross-cutting integration test spans packages
- **WHEN** an integration test verifies bundle installation or evaluation behavior
- **THEN** it imports the owning public modules or executes committed bundles

### Requirement: Architecture documentation matches the committed import graph

`ARCHITECTURE.md` MUST describe the current package responsibilities, direct module imports, bundle graph, and
dependency direction represented by committed imports, and MUST describe retired components as retired.

#### Scenario: Package layout changes
- **WHEN** packages, entry modules, or bundle targets change
- **THEN** the architecture document is updated in the same change and names no obsolete path

#### Scenario: Retired component is documented
- **WHEN** a reader looks for the MCP server or hosted deployment
- **THEN** the document states that it was retired and names the hooks-based replacement

## REMOVED Requirements

### Requirement: Source packages have explicit ownership and public entry modules

### Requirement: Portable packages exclude runtime-specific capabilities

### Requirement: Package dependencies follow the documented direction

### Requirement: Tests respect package ownership

### Requirement: Architecture documentation matches the source graph
