## Why

The repository currently relies on convention to keep broad TypeScript types at system boundaries, while tests and utilities can still bypass checking through assertions or unchecked JSON decoding. A documented and executable policy is needed so type safety remains consistent as runtime entrypoints and hosted adapters evolve.

## What Changes

- Add repository contribution rules that prohibit the `object` and `any` types and prohibit type assertions used to bypass type checking.
- Permit `unknown` only for values entering from external systems, require immediate Zod validation, and require conversion to a specific internal structure before the value is propagated.
- Add a Deno lint task that combines built-in lint rules with repository-local rules for the constraints that Deno does not enforce natively.
- Preserve `as const` const assertions while rejecting unsafe `as Type`, angle-bracket assertions, and equivalent assertion-based escapes.
- Refactor existing production, smoke, and test code to remove unsafe assertions, unnecessary `unknown` annotations, and unchecked `JSON.parse()` or `Response.json()` result traversal.
- Add focused tests for the local lint rules and regression tests for typed external-boundary parsing without changing runtime MCP behavior.

## Capabilities

### New Capabilities

- `typescript-type-safety`: Defines contributor-facing TypeScript type restrictions, external-input validation requirements, and Deno lint enforcement for repository code.

### Modified Capabilities

None.

## Impact

- Affects `CONTRIBUTING.md`, `deno.jsonc`, TypeScript source, tests, smoke utilities, and new repository-local Deno lint plugin code under `src/`.
- Adds a required `deno task lint` validation step without adding a runtime dependency or changing `deno.lock`.
- Tightens contributor workflow and may reject code that previously passed `deno check`, but does not change MCP protocols, deployment configuration semantics, model-context output, or persisted data.
- Must coordinate file paths with the active `consolidate-runtime-entrypoints` change so lint plugin, fixtures, and updated validation targets follow the final `src/` layout.
