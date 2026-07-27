## Why

Expected failures are currently represented by a mix of custom exceptions, third-party exceptions, rejected
promises, and direct response construction, so function signatures do not expose which failures callers must
handle. Introducing one explicit result policy now will make recoverable control flow reviewable by humans, AI
agents, and the TypeScript checker without treating unexpected defects as ordinary domain outcomes.

## What Changes

- Add `neverthrow` as the repository's portable `Result` and `ResultAsync` implementation.
- Model repository-owned expected failures with package-local discriminated unions whose discriminants use native
  TypeScript string enums.
- Return typed results for expected process arguments, listener and deployment configuration, hosted runtime
  configuration, authentication rejection, request parsing, request bounds, timeout, and cancellation outcomes.
- Replace the hosted authentication extension point's exception-signaling behavior with a typed authentication
  result contract while preserving the middleware abstraction, authentication modes, and HTTP behavior.
- Normalize known Zod, JOSE, JSON, Web Platform, Deno, and MCP SDK failures at their owning adapters; allow unknown
  or invariant-breaking failures to remain exceptions handled by an outer exception boundary.
- Preserve existing HTTP status codes, JSON-RPC responses, process exit behavior, telemetry classification,
  cancellation cleanup, deployment behavior, and smoke-test behavior.
- Create a root `AGENTS.md` and update `CONTRIBUTING.md` so human and AI contributors follow the same explicit-error
  policy, including prohibitions on global error unions, `Result<T, Error>`, unsafe unwrapping, and indiscriminate
  conversion of unknown exceptions.
- **BREAKING (repository composition API)**: exported source-package factories that currently parse configuration
  while returning only a handler or server may instead accept validated configuration or return a typed result;
  root process, serverless, HTTP, and MCP invocation contracts remain unchanged.

## Capabilities

### New Capabilities

- `explicit-error-handling`: Defines typed expected-failure results, package-local error ownership, third-party
  exception normalization, outer exception boundaries, contributor guidance, and portability verification.

### Modified Capabilities

- `hosted-mcp-deployment`: Makes authentication middleware return a typed authentication result while retaining the
  existing fail-closed security and hosted response contract.

## Impact

- Affected code: `src/process/`, `src/hosted/`, `src/deploy/`, their unit and integration tests, and the root runtime
  composition paths that consume typed startup or request failures.
- Documentation: create `AGENTS.md` and extend `CONTRIBUTING.md` with the explicit-error policy.
- Dependencies: add the focused `neverthrow` package to `deno.jsonc` and `deno.lock`; no framework or second lint
  toolchain is introduced.
- TypeScript APIs: package-private parser, configuration, authentication, and request-processing signatures change
  to return `Result` or `ResultAsync`; exported repository composition factories may also change where they currently
  hide configuration failure. Public process invocation, MCP, HTTP, deployment, and model-context behavior remains
  unchanged.
- Portability: Deno type checking and the Cloudflare Worker bundle must verify that the dependency introduces no
  Node compatibility requirement into shared runtime graphs.
