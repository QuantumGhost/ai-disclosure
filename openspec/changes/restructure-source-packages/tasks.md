## 1. Architecture Contract

- [ ] 1.1 Add an integration test that inspects the final TypeScript dependency graph and fails until the documented
  package inventory, public entry modules, and dependency direction exist.
- [ ] 1.2 Define the exact old-to-new module path map for `model_context`, `mcp`, `hosted`, `process`, `deploy`,
  `smoke`, and `tooling/lint` without changing runtime contracts.

## 2. Portable Domain and MCP Packages

- [ ] 2.1 Create `src/model_context/`, move its portable schemas, normalization, states, and resolver contracts behind
  explicit public entry modules, and relocate the corresponding unit tests.
- [ ] 2.2 Move Deno environment and filesystem context providers out of the model-context package into private
  `src/process/` modules, preserving local fallback precedence and integration coverage.
- [ ] 2.3 Create `src/mcp/`, move MCP request-metadata projection and server composition into public and private package
  modules, and update package-local unit tests.
- [ ] 2.4 Require MCP server composition to receive an explicit resolver and verify that portable model-context and MCP
  modules contain no Deno filesystem, environment, process, signal, or listener dependency.

## 3. Hosted and Process Packages

- [ ] 3.1 Reshape `src/hosted/` into portable private HTTP, authentication, configuration, binding, and telemetry
  modules with explicit Deno and Cloudflare public adapter entry modules.
- [ ] 3.2 Move stdio startup, self-hosted listener lifecycle, and process-mode parsing into `src/process/`, using private
  modules for implementation details and public modules only where root entrypoints require them.
- [ ] 3.3 Update `main.ts` and `serverless.ts` to compose public package entry modules while preserving stdio,
  self-hosted Deno, Deno Deploy, and Cloudflare lifecycle behavior.
- [ ] 3.4 Update hosted and process unit tests to import their owning package's public or private modules according to
  the package visibility contract.

## 4. Tooling Packages

- [ ] 4.1 Move Codex smoke request rewriting, result parsing, and JSON support from hosted or root modules into private
  `src/smoke/` modules and update the smoke command and unit tests.
- [ ] 4.2 Keep deployment command entry modules public to Deno tasks, move reusable deployment builders behind private
  `src/deploy/` modules, and update their unit tests.
- [ ] 4.3 Keep the repository lint plugin isolated under `src/tooling/lint/` and verify that no runtime package imports
  deployment, smoke, or lint tooling.

## 5. Import, Configuration, and Documentation Migration

- [ ] 5.1 Update source-mirrored integration tests to their associated package paths and cross-cutting integration
  tests to public package modules or root runtime entrypoints.
- [ ] 5.2 Update Deno check, unit-test, coverage preparation, smoke, and deployment task inputs for every relocated
  module without changing permissions or thresholds.
- [ ] 5.3 Update `ARCHITECTURE.md` with the final package responsibilities, public entry modules, portable boundaries,
  and allowed dependency direction.
- [ ] 5.4 Remove obsolete source paths and compatibility re-export modules, then verify every cross-package production
  import targets an explicit public entry module.

## 6. Validation

- [ ] 6.1 Run formatting, lint, type checking, and the focused package and architecture tests; resolve only
  relocation-related failures.
- [ ] 6.2 Run the full unit and integration suites, including runtime entrypoint and Cloudflare bundle regressions.
- [ ] 6.3 Run unit and integration coverage verification and confirm the existing line, branch, and function
  thresholds remain satisfied.
