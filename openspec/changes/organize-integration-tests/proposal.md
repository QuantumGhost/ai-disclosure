## Why

Integration tests are currently colocated with production modules under `src/`, which obscures the boundary between
package-level unit coverage and tests that require filesystem, process, network, database, or other external I/O.
A dedicated integration-test tree makes that boundary visible while preserving source-oriented navigation where a
test targets a specific module.

## What Changes

- Document the repository's unit-versus-integration classification and placement rules in `CONTRIBUTING.md`, including
  the explicit rule that reading environment variables alone is permitted in unit tests.
- Keep unit tests colocated with their source packages under `src/`.
- Move all integration tests out of source packages and into the root `tests/` directory.
- Mirror the source directory structure under `tests/` when an integration test primarily exercises a specific source
  module, and group broader integration tests into semantically named directories.
- Update Deno test and lint configuration so the relocated tests retain the existing permissions, validation, and
  coverage thresholds.

## Capabilities

### New Capabilities

- `test-suite-organization`: Defines test classification, source-colocated unit tests, root-level integration-test
  placement, layout rules, and validation coverage for both trees.

### Modified Capabilities

- `runtime-entrypoints`: Allows integration-test TypeScript files to live under the root `tests/` tree instead of
  requiring every test file to reside under `src/`.

## Impact

- Moves the existing `*.integration_test.ts` files from `src/` to `tests/` and updates their relative imports and any
  repository-relative path assumptions.
- Updates `deno.jsonc` test and lint inputs without changing runtime APIs, production behavior, dependencies, or
  coverage thresholds.
- Updates `CONTRIBUTING.md` as the contributor-facing source of truth for test classification and placement.
