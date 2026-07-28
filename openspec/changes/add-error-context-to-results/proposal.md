## Why

Expected failures currently retain their semantic recovery data but lose the stack that identifies where the failure originated. This makes explicitly propagated failures substantially harder to diagnose than unexpected exceptions, especially after they cross package boundaries.

## What Changes

- Add a portable, repository-owned `ErrorContext` contract and constrained `Result` / `ResultAsync` aliases over `neverthrow`.
- Capture one native `Error` at an expected failure's origin and preserve it while callers propagate or translate the failure.
- Allow callers to append ordered, non-sensitive operation labels when translating a failure across an abstraction boundary.
- Keep recovery data in package-owned discriminated unions and allow each union to choose a domain-appropriate discriminator instead of imposing one repository-wide field name.
- Preserve existing HTTP responses, process diagnostics, telemetry classifications, cleanup behavior, and unknown-exception propagation.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `explicit-error-handling`: Require every expected failure to carry an origin trace and ordered diagnostic context without turning native `Error` into the recovery type or retaining arbitrary causes.
- `source-package-architecture`: Add the portable shared result package as a dependency available to repository packages without changing the existing runtime and tooling dependency direction.

## Impact

- Affects expected-failure types and their construction in process, deployment, hosted configuration, authentication, and hosted request-control code.
- Adds a portable source package that wraps the existing `neverthrow` dependency; no new dependency or framework is introduced.
- Updates tests that currently compare whole failure objects so they assert semantic variants separately from diagnostic trace data.
- Changes internal TypeScript result error shapes but does not change public MCP, HTTP, CLI, deployment, or smoke-test contracts.
