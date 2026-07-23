## Context

The repository currently presents three runtime entry modules:

- `main.ts` starts the local stdio transport.
- `hosted.ts` starts `Deno.serve` for both Deno Deploy and self-hosted Deno.
- `cloudflare/worker.ts` exports the Cloudflare module-worker `fetch` handler.

Several integration tests also live at the repository root, while executable smoke utilities live under `scripts/`. The application behavior is already shared under `src/`, so this public file layout overstates the number of distinct runtime contracts.

The runtime boundary cannot be collapsed safely by statically importing every adapter from one universal module. The MCP SDK stdio transport imports `node:process` and uses Node stream and `Buffer` APIs. Cloudflare Workers is deliberately supported without `nodejs_compat`, and Wrangler follows the complete static import graph even when a runtime branch would never execute. A universal static graph would therefore couple the Cloudflare bundle to Node-only stdio code.

The existing hosted protocol, configuration, security, and context-resolution behavior must remain unchanged. The change reorganizes startup composition and repository layout rather than redefining the MCP application.

## Goals / Non-Goals

**Goals:**

- Expose exactly two root-level TypeScript runtime entrypoints organized by runtime class rather than hosting vendor.
- Use `main.ts` as the process entrypoint for local stdio and self-hosted Deno HTTP modes.
- Use `serverless.ts` as the native serverless entrypoint for both Deno Deploy and Cloudflare Workers.
- Keep the Cloudflare bundle free of stdio and Node-only dependencies without enabling `nodejs_compat`.
- Move non-entrypoint TypeScript implementation, tests, runtime adapters, and smoke utilities under `src/`.
- Preserve existing stdio startup compatibility, hosted behavior, configuration names, deployment targets, and test coverage requirements.
- Make deployment manifests invoke the real entrypoint contract directly while retaining Deno tasks only as optional command aliases.

**Non-Goals:**

- Change MCP methods, resources, structured responses, request metadata handling, authentication, origin policy, request bounds, telemetry, or rate limiting.
- Remove stdio, self-hosted Deno, Deno Deploy, or Cloudflare Workers support.
- Enable Cloudflare Node compatibility or replace the SDK stdio transport.
- Move project metadata, documentation, OpenSpec artifacts, or platform deployment manifests into `src/` when their tools conventionally require another location.
- Introduce a general-purpose CLI framework or a new runtime dependency.

## Decisions

1. Define two public entrypoints by runtime lifecycle.

   The repository root will contain exactly two TypeScript program files:

   | Entrypoint | Runtime class | Supported modes |
   | --- | --- | --- |
   | `main.ts` | Long-lived Deno process | Local stdio, self-hosted HTTP |
   | `serverless.ts` | Platform-loaded serverless module | Deno Deploy, Cloudflare Workers |

   This division follows the meaningful lifecycle boundary. Process modes own stdin, listeners, signals, and explicit startup. Serverless modes are loaded by a platform and must avoid process-specific imports and side effects.

   The rejected alternative is one universal `main.ts`. It would require Cloudflare Node compatibility, a custom stdio transport, or build-time conditional import machinery. Each option adds more runtime or build complexity than the removed entrypoint is worth.

2. Make `main.ts` a small process-mode dispatcher.

   `main.ts` will delegate to internal functions under `src/` and support:

   - no arguments: start stdio for backward compatibility;
   - `stdio`: start stdio explicitly;
   - `serve`: start the self-hosted Deno HTTP listener with the existing listener configuration and graceful signal handling;
   - any other argument: report usage and exit unsuccessfully before starting a transport.

   The entrypoint will not contain MCP registration, context parsing, HTTP policy, or listener implementation. Those concerns remain internal and independently testable.

   A configuration-only environment switch was rejected because process mode is part of the invocation contract, not application configuration. An explicit argument makes Docker, systemd, and local commands auditable without adding another environment variable.

3. Make `serverless.ts` a dual-native serverless module.

   `serverless.ts` will import only the hosted Web Standard application graph and platform binding adapters. It will expose both native platform shapes:

   - When executed as the main module in Deno Deploy, it starts the shared hosted handler through managed `Deno.serve` without self-hosted listener or signal configuration.
   - When imported by Cloudflare Workers, it exports the native module-worker object whose `fetch(request, env, ctx)` method creates or reuses the shared hosted handler.

   The Deno startup guard must require both a Deno runtime and main-module execution so importing `serverless.ts` in tests or loading it in Cloudflare has no listener side effect. The module must not import `src/stdio.ts`, the SDK stdio transport, Node built-ins, or the process dispatcher.

   Combining Deno Deploy and Cloudflare Workers is safe because both hosted paths already share the `Request -> Promise<Response>` handler and differ only in configuration projection and platform invocation shape. Self-hosted Deno remains in `main.ts` because it owns process signals and listener configuration.

4. Treat root layout as a public-surface contract.

   Runtime implementation and validation code will be organized under `src/` by responsibility. The target shape is conceptually:

   ```text
   main.ts
   serverless.ts
   src/
     context.ts
     server.ts
     stdio.ts
     hosted/
       bindings.ts
       capabilities.ts
       cloudflare.ts
       config.ts
       deno.ts
       handler.ts
       process.ts
     runtime/
       process tests
       serverless tests
       deployment tests
     smoke/
       hosted.ts
       codex.ts
   ```

   Exact internal filenames may follow existing conventions, but every committed root-level `.ts` file other than `main.ts` and `serverless.ts` must move under `src/`. The same rule applies to TypeScript smoke utilities currently under `scripts/`; deployment manifests and shell-independent project metadata remain outside `src/`.

5. Keep Deno tasks as aliases, not startup abstractions.

   The task definitions will resolve to the two public entrypoints:

   - the stdio task invokes `main.ts stdio`;
   - the local HTTP task invokes `main.ts serve`;
   - Deno Deploy selects `serverless.ts` as its runtime entrypoint;
   - Wrangler selects `serverless.ts` as its Worker entrypoint.

   Docker and systemd will invoke `main.ts serve` directly. Documentation will describe these direct commands first and may mention tasks as development conveniences. Deployment tasks remain appropriate because they wrap platform CLI arguments rather than define application runtime behavior.

6. Preserve adapter and configuration boundaries.

   Consolidating entry modules will not collapse the internal adapters into platform conditionals inside the shared application. Deno environment reading, Cloudflare binding projection, self-hosted listener lifecycle, hosted request handling, and stdio transport construction remain separate internal functions composed by the two public entrypoints.

   Existing adapter-contract and protocol-conformance tests will be retained after relocation. New structural tests will verify the root TypeScript inventory, deployment references, process-mode dispatch, serverless import safety, and absence of Node-only stdio dependencies from the Cloudflare build.

## Risks / Trade-offs

- [Wrangler accidentally includes the stdio graph] -> Keep `serverless.ts` imports restricted to hosted modules and verify the generated Worker bundle does not contain the SDK stdio transport, `node:process`, or stdio `Buffer` usage.
- [Importing `serverless.ts` starts a Deno listener during tests] -> Gate managed startup on both Deno runtime detection and main-module execution, and add an import-without-side-effects test.
- [Deno Deploy and Cloudflare module semantics diverge] -> Preserve their native invocation shapes in the same module and run platform-specific build, preview, deployment, and protocol smoke checks.
- [External scripts reference removed entry files] -> Document the direct path migration from `hosted.ts` to `main.ts serve` and from `cloudflare/worker.ts` to `serverless.ts`.
- [Moving tests changes unit and integration coverage classification] -> Preserve the existing I/O-based classification and update explicit Deno test targets and coverage preparation paths before removing old files.
- [The root-layout rule is interpreted as moving manifests or documentation] -> Define the contract specifically for TypeScript program and implementation files; keep tool-owned metadata and deployment artifacts in conventional locations.
- [A combined process dispatcher acquires application logic] -> Limit `main.ts` to argument validation and adapter composition, with behavior implemented and tested under `src/`.

## Migration Plan

1. Move root-level tests and smoke utilities under `src/`, update imports and Deno task paths, and confirm coverage classification remains unchanged.
2. Extract the self-hosted listener and graceful-shutdown behavior from `hosted.ts` into an internal process adapter.
3. Extend `main.ts` with backward-compatible stdio dispatch and the explicit `serve` mode, then update Docker, systemd, and local documentation to invoke it directly.
4. Move the Cloudflare adapter implementation under `src/` and add `serverless.ts` with native Deno Deploy execution and Cloudflare `fetch` export behavior.
5. Update Deno Deploy and Wrangler entrypoint declarations, deployment tests, smoke paths, and architecture documentation.
6. Verify stdio, self-hosted Deno, Deno Deploy, and Cloudflare Workers behavior and confirm the Cloudflare build remains free of Node-only stdio dependencies.
7. Remove `hosted.ts`, `cloudflare/worker.ts`, obsolete root-level test files, and the obsolete TypeScript smoke-script layout after all references are migrated.

Rollback is file-layout-only and requires no data migration. Restore the previous thin entry modules as wrappers around the internal adapters and revert deployment references if a platform cannot load the consolidated serverless module reliably.

## Open Questions

None. The process/serverless split and the interpretation of the root-layout constraint are established by this change.
