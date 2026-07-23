## 1. Internalize Runtime and Validation Modules

- [x] 1.1 Define the target `src/` directories for process runtime helpers, hosted platform adapters, relocated tests, and smoke utilities while preserving existing module responsibilities.
- [x] 1.2 Move the self-hosted listener configuration, `Deno.serve` lifecycle, and graceful signal handling from `hosted.ts` into an internal process adapter under `src/`.
- [x] 1.3 Move the Cloudflare Worker construction and binding projection from `cloudflare/worker.ts` into an internal hosted adapter under `src/` without importing stdio or process-only modules.
- [x] 1.4 Move all root-level TypeScript test files under purpose-specific `src/` locations and preserve their unit-versus-integration classification based on I/O behavior.
- [x] 1.5 Move the TypeScript hosted and Codex smoke utilities from `scripts/` under `src/` and update their internal imports without changing smoke behavior or isolation guarantees.

## 2. Consolidate Process Startup in main.ts

- [x] 2.1 Add a small, independently testable process-mode parser that accepts no argument, `stdio`, or `serve` and rejects unsupported arguments with usage information.
- [x] 2.2 Update `main.ts` so no-argument and explicit `stdio` modes delegate to the existing stdio adapter and preserve the current Codex startup contract.
- [x] 2.3 Update `main.ts` so `serve` delegates to the internal self-hosted Deno adapter with existing host, port, authentication configuration, and graceful shutdown behavior.
- [x] 2.4 Add unit tests for process-mode selection and integration tests proving stdio, self-hosted HTTP, invalid argument, startup failure, and signal shutdown behavior through `main.ts`.

## 3. Add the Unified Serverless Entrypoint

- [x] 3.1 Add root-level `serverless.ts` that imports only the hosted Web Standard graph and exports the native Cloudflare module-worker handler.
- [x] 3.2 Add guarded Deno main-module startup in `serverless.ts` that invokes managed `Deno.serve` for Deno Deploy without reading self-hosted listener settings.
- [x] 3.3 Add tests proving importing `serverless.ts` has no listener or process side effect and that its Deno and Cloudflare configuration paths produce equivalent hosted behavior.
- [x] 3.4 Add a Cloudflare bundle verification that succeeds without `nodejs_compat` and rejects accidental inclusion of the SDK stdio transport, `node:process`, or other process-only dependencies.

## 4. Update Invocation and Deployment Definitions

- [x] 4.1 Update `deno.jsonc` check, test, coverage, stdio, local HTTP, smoke, and Deno Deploy paths for the relocated modules and the `main.ts` / `serverless.ts` contract.
- [x] 4.2 Update `wrangler.jsonc` to use `serverless.ts` as the sole Cloudflare Worker main module while preserving existing bindings and compatibility settings.
- [x] 4.3 Update the Docker image and systemd service to invoke `main.ts serve` directly and retain existing permissions, health checks, signal handling, and environment-file behavior.
- [x] 4.4 Update deployment regression tests to assert the two-entrypoint references, the exact root-level TypeScript inventory, absence of embedded secrets, and removal of third runtime module paths.
- [x] 4.5 Update GitHub deployment and validation workflow references affected by relocated tests or smoke utilities without changing deployment credentials or target selection behavior.

## 5. Remove Legacy Entrypoints and Update Documentation

- [x] 5.1 Remove `hosted.ts` after all self-hosted and Deno Deploy references have moved to `main.ts serve` or `serverless.ts`.
- [x] 5.2 Remove `cloudflare/worker.ts` and any obsolete empty source or script directories after all Worker imports and tests use internal adapters plus `serverless.ts`.
- [x] 5.3 Update `README.md` to document direct `main.ts` process commands, the serverless deployment entry, Deno tasks as optional aliases, and migration from removed entry paths.
- [x] 5.4 Update `ARCHITECTURE.md` to describe the process/serverless lifecycle split, the two-entrypoint dependency boundary, and the root-level TypeScript layout contract.

## 6. Validate Behavior and Packaging

- [x] 6.1 Run `deno task fmt` and verify the relocated source, tests, configuration, and documentation are formatted.
- [x] 6.2 Run `deno task check` and verify both public entrypoints and all relocated executable utilities type-check.
- [x] 6.3 Run `deno task test` and verify stdio, self-hosted Deno, hosted handler, Deno adapter, Cloudflare adapter, deployment, and source-layout regression coverage.
- [x] 6.4 Generate and verify unit and integration coverage with `deno task coverage:unit` and `deno task coverage:integration`, retaining raw profiles under `coverage/unit/` and `coverage/integration/`.
- [x] 6.5 Run the local hosted and isolated Codex smoke checks through the new entrypoint paths and confirm existing known, unknown, unavailable, concurrency, and sessionless behavior.
- [x] 6.6 Run Cloudflare bundle or preview verification and Deno Deploy preview or non-production deployment verification for `serverless.ts`, then run the hosted protocol smoke suite against both platform paths.
- [x] 6.7 Run `openspec validate consolidate-runtime-entrypoints --type change --strict` and resolve all proposal, design, specification, and task validation errors.
