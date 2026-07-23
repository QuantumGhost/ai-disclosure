## Context

The repository exposes two root runtime entrypoints but does not yet expose an equally clear internal architecture.
`src/context.ts` combines portable model-context parsing with Deno environment and filesystem access,
`src/server.ts` gives the shared MCP application a local-runtime default, and `src/hosted/` contains both production
HTTP delivery and Codex smoke support. Cross-directory callers import individual implementation modules because
packages do not have explicit public entry modules.

The repository must continue to target Deno and Cloudflare Workers, keep `main.ts` and `serverless.ts` as its only
public TypeScript runtime entrypoints, preserve all MCP and HTTP behavior, and avoid a new framework or runtime
dependency. `organize-integration-tests` is expected to run first so this migration updates the final `tests/`
layout rather than moving integration tests twice. `enforce-package-private-imports` is expected to run after this
change so its rule encodes intentional package ownership.

## Goals / Non-Goals

**Goals:**

- Make package ownership and allowed dependency direction obvious from the source tree.
- Give cross-package callers explicit, narrow public entry modules.
- Keep Web Platform-compatible domain and application code free from Deno filesystem, environment, process, and
  listener dependencies.
- Place runtime adapters and tooling beside the platform or workflow knowledge they own.
- Preserve runtime, protocol, deployment, security, telemetry, and coverage behavior during relocation.
- Update `ARCHITECTURE.md` so the documented architecture and import graph describe the same system.

**Non-Goals:**

- Changing MCP tool or resource schemas, hosted HTTP routes, configuration variables, or deployment manifests.
- Adding package publishing, workspace metadata, a framework, or a second build system.
- Implementing package-private lint enforcement; that remains in `enforce-package-private-imports`.
- Performing the broader type, enum, literal, or boundary-parser remediation owned by
  `align-code-with-contributing-guidelines`.
- Redesigning working request, authentication, cancellation, telemetry, or model-context behavior.

## Decisions

### Organize packages by owned knowledge

The source tree will use these ownership boundaries:

| Package | Owned knowledge |
| --- | --- |
| `src/model_context/` | Model-context states, schemas, normalization, and resolver contracts |
| `src/mcp/` | MCP tool/resource contract, request-metadata projection, and server composition |
| `src/hosted/` | Portable hosted HTTP policy plus Deno and Cloudflare delivery adapters |
| `src/process/` | Local stdio, Deno process-mode selection, file/environment fallback, and listener lifecycle |
| `src/deploy/` | Deployment command construction and command entry modules |
| `src/smoke/` | Hosted and Codex smoke commands plus their private support code |
| `src/tooling/lint/` | Repository-local Deno lint plugin and fixtures |

This decomposition follows information ownership rather than execution order. A single broad `src/core/` package
was considered, but it would combine model-context policy with MCP SDK composition and make its public surface
larger than necessary. Keeping the current layout and adding comments was rejected because Deno-specific context
providers and smoke support would remain mixed into shared runtime packages.

### Use explicit public entry modules and private implementation modules

Each package will expose only the modules required by another package or a root/tooling entrypoint. A package may
have more than one public entry module when separate static dependency graphs are required, such as Deno and
Cloudflare hosted adapters. All other implementation modules will use an `_` filename prefix and remain importable
only within their owning package and its directly associated tests.

Cross-package imports will target public entry modules rather than implementation files. Colocated unit tests may
import their package's private modules. Source-mirrored integration tests may import private modules only for the
single package they directly test; cross-cutting integration tests must exercise public entrypoints or public package
modules.

A single `mod.ts` barrel for every package was considered, but it would merge Deno-only and Cloudflare-compatible
graphs through static re-exports. Explicit platform entry modules keep public intent visible without contaminating
the serverless bundle.

### Isolate the portable model-context and MCP layers

`src/model_context/` will contain no Deno globals and no filesystem or process access. The Deno file/environment
provider and local resolver composition will move to `src/process/`. The MCP package will consume an injected
resolver instead of selecting a local resolver by default, so the shared application cannot silently acquire a
runtime-specific dependency.

The hosted request path will continue to use Web Platform APIs and request-scoped model metadata. Deno Deploy,
self-hosted Deno, local stdio, and Cloudflare Workers will compose concrete adapters only at their public entry
modules.

Keeping local fallback helpers in the model-context module was considered because tree shaking currently prevents
execution in hosted mode. It was rejected because static compatibility is an architectural property, not merely a
runtime side-effect property.

### Keep tooling outside production package ownership

Codex smoke request rewriting, event parsing, and JSON fixture schemas will move from `src/hosted/` and the root
`src/json.ts` module into private `src/smoke/` support modules. Deployment argument builders remain under
`src/deploy/`, with command files treated as tooling entry modules and reusable builders kept package-private.

This prevents production packages from exporting APIs solely for smoke or command tests and keeps special-purpose
tooling knowledge out of the hosted application interface.

### Make the dependency direction explicit

Runtime package dependencies will flow in this direction:

```text
model_context <- mcp <- hosted <- process
                     ^        ^
                     |        |
                 root entrypoints
```

`deploy`, `smoke`, and `tooling/lint` are tooling packages. They may consume public runtime package interfaces when
their workflow requires them, but runtime packages must not import tooling packages. `model_context` must not import
MCP, hosted, process, deployment, smoke, or lint modules. `mcp` must not import hosted, process, deployment, smoke, or
lint modules. Cloudflare-compatible graphs must not import `process`.

### Treat relocation as a behavior-preserving migration

Tests will move with their owning unit-test modules, while the already separated integration tests will update only
their source imports. Deno task file lists, coverage preparation inputs, smoke commands, deployment commands, and
bundle assertions will be updated atomically with the moves. No compatibility wrapper modules will remain at old
paths because they would preserve ambiguous ownership and weaken later boundary enforcement.

### Apply the exact module path migration

The implementation uses this old-to-new map. Public entry modules have no leading underscore; every other
production module is package-private.

| Old path | New path |
| --- | --- |
| `src/context.ts` | Portable behavior in `src/model_context/model_context.ts`; Deno providers in `src/process/_model_context.ts`; request metadata in `src/mcp/_request_metadata.ts` |
| `src/context.test.ts` | `src/model_context/model_context.test.ts` and `src/process/_model_context.test.ts` |
| request-metadata tests from `src/context.test.ts` | `src/mcp/_request_metadata.test.ts` |
| `src/server.ts` | `src/mcp/server.ts` |
| `src/server.test.ts` | `src/mcp/server.test.ts` |
| `src/stdio.ts` | `src/process/_stdio.ts` |
| `src/runtime/process_mode.ts` | `src/process/_mode.ts` |
| `src/runtime/process_mode.test.ts` | `src/process/_mode.test.ts` |
| `src/hosted/auth.ts` | `src/hosted/_auth.ts` |
| `src/hosted/bindings.ts` | `src/hosted/_bindings.ts` |
| `src/hosted/capabilities.ts` | `src/hosted/_telemetry.ts` |
| `src/hosted/config.ts` | `src/hosted/_config.ts` |
| `src/hosted/handler.ts` | `src/hosted/_handler.ts` |
| `src/hosted/process.ts` | `src/process/_serve.ts` |
| `src/hosted/process.test.ts` | `src/process/_serve.test.ts` |
| `src/hosted/codex_smoke.ts` | `src/smoke/_codex.ts` |
| `src/hosted/codex_smoke.test.ts` | `src/smoke/_codex.test.ts` |
| `src/json.ts` | `src/smoke/_json.ts` |
| `src/deploy/cloudflare.ts` | `src/deploy/_cloudflare.ts` |
| `src/deploy/cloudflare.test.ts` | `src/deploy/_cloudflare.test.ts` |
| `src/deploy/deno.ts` | `src/deploy/_deno.ts` |
| `src/deploy/deno.test.ts` | `src/deploy/_deno.test.ts` |
| `tests/src/context.test.ts` | `tests/process/model_context.test.ts` |

`src/hosted/cloudflare.ts`, `src/hosted/deno.ts`, `src/deploy/*_command.ts`, `src/smoke/*.ts`, and
`src/tooling/lint/plugin.ts` retain their paths as public platform or tooling entry modules. `src/process/main.ts` is
the new public process entry module used by the root `main.ts` dispatcher.

## Risks / Trade-offs

- [Large file relocation obscures semantic changes] -> Keep this change behavior-preserving, review rename detection,
  and defer non-required type cleanup to the following compliance change.
- [A public facade widens the package API] -> Export only declarations with an identified cross-package caller and
  keep test-only declarations in `_` modules.
- [A barrel contaminates the Cloudflare dependency graph] -> Use separate public platform entry modules instead of a
  universal hosted barrel and retain the Wrangler bundle regression test.
- [Integration tests lose legitimate private access after moving under `tests/`] -> Associate only source-mirrored
  tests with one package and require cross-cutting tests to use public interfaces.
- [Concurrent changes edit the same import lists or task configuration] -> Apply this change after
  `organize-integration-tests` and re-read the final tree before implementation.

## Migration Plan

1. Apply and validate `organize-integration-tests` so the test directory contract is stable.
2. Introduce the target package directories and public entry modules with tests that describe the intended imports.
3. Move portable model-context and MCP application code, then remove runtime-specific defaults from shared modules.
4. Move process, hosted adapter, deployment, and smoke implementation files into their owning packages.
5. Update root entrypoints, unit and integration imports, Deno tasks, coverage preparation, and architecture docs.
6. Verify the Cloudflare bundle graph, both runtime entrypoints, all tests, and both coverage thresholds.
7. Apply contributor-guideline remediation, then package-private lint enforcement against the stable package map.

Rollback restores the previous file paths and imports. The change has no persistent data, protocol, or deployment
state migration.

## Open Questions

None. The module map above is authoritative for this migration.
