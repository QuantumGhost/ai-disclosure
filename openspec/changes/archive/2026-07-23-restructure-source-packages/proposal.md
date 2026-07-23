## Why

The current source tree mixes domain policy, MCP application composition, runtime adapters, deployment tooling, and
smoke-test support across broad directories and root-level modules. Explicit package ownership and dependency
direction are needed before repository visibility rules can be applied consistently or enforced mechanically.

## What Changes

- Define a package architecture for model-context domain logic, MCP application composition, local runtime support,
  hosted HTTP delivery, deployment tooling, smoke tooling, and repository lint tooling.
- Give each package an explicit public facade and keep implementation modules package-private by default.
- Separate Web Platform-compatible domain and application code from Deno-specific environment, filesystem, process,
  and listener adapters.
- Move misplaced modules, including Codex smoke support currently located in the hosted runtime package, into their
  owning package.
- Update imports, colocated unit tests, runtime entrypoints, Deno task inputs, and architecture documentation to match
  the new ownership model without changing runtime behavior.
- Document the allowed package dependency direction so later lint enforcement can encode stable architecture rather
  than the incidental pre-migration directory layout.

## Capabilities

### New Capabilities

- `source-package-architecture`: Defines source package responsibilities, public facades, private implementation
  ownership, portable core boundaries, and allowed dependency direction.

### Modified Capabilities

- `runtime-entrypoints`: Requires the two public runtime entrypoints to compose the new package facades while
  preserving their existing process and serverless lifecycle contracts.

## Impact

- Relocates TypeScript implementation and colocated unit-test files under `src/` and updates internal imports.
- Updates `main.ts`, `serverless.ts`, `ARCHITECTURE.md`, and Deno task inputs that name relocated modules.
- Preserves the public MCP tool and resource contracts, hosted HTTP routes, configuration variables, deployment
  manifests, runtime entrypoint inventory, dependencies, and coverage thresholds.
- Establishes the package map consumed by the subsequent contributor-guideline remediation and package-private lint
  enforcement changes.
