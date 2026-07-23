## Why

The repository documents package-private modules through an `_` filename prefix, but the convention is not enforced.
An automated check is needed to prevent production code, unit tests, or re-exports from accidentally widening
package boundaries as the module graph evolves.

## What Changes

- Add Deno-native lint enforcement for imports and re-exports of `_`-prefixed package-private modules.
- Permit package-private imports only from production code and unit tests owned by the same package.
- Exclude integration test modules under the root `tests/` tree from this lint rule until an explicit dependency
  policy defines which packages each integration test directly tests.
- Reject re-exports that expose a package-private module outside its owning package.
- Cover static imports, type-only imports, exports with a source, and statically resolvable dynamic imports.
- Add focused in-memory lint plugin tests for accepted and rejected package-boundary cases.
- Exclude package dependency matrices, circular-dependency detection, and transitive graph validation from this
  change.

## Capabilities

### New Capabilities

- `module-boundaries`: Defines and enforces package-private module visibility for repository imports and re-exports.

### Modified Capabilities

None.

## Impact

- Affects the repository-local Deno lint plugin, its unit tests, and lint configuration.
- Coordinates with `organize-integration-tests`, which moves integration tests to `tests/**/*.test.ts`; enforcement
  must use the directory boundary rather than the filename suffix to classify tests.
- May require renaming internal modules with `_` prefixes or correcting imports that violate the documented package
  boundary.
- Adds no runtime dependency and does not change application behavior, protocols, deployment behavior, or public
  runtime APIs.
