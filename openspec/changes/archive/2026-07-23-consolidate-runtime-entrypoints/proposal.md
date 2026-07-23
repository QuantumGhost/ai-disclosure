## Why

The repository currently exposes three runtime entry modules and leaves several tests and executable utilities at the project root, which makes the supported startup contract look broader and more fragmented than the application architecture requires. Consolidating the public surface around process and serverless runtime classes will make startup behavior explicit while keeping platform-specific mechanics behind internal adapters.

## What Changes

- Expose exactly two root-level TypeScript runtime entrypoints:
  - `main.ts` for local stdio and self-hosted Deno process modes.
  - `serverless.ts` for Deno Deploy and Cloudflare Workers.
- Make `main.ts` dispatch an explicit process mode while preserving no-argument stdio startup compatibility; self-hosted HTTP startup will use a `serve` mode.
- Make `serverless.ts` provide both the native Deno Deploy `Deno.serve` startup path and the native Cloudflare module-worker `fetch(request, env, ctx)` export without importing stdio or Node-only transport code.
- Move all non-entrypoint application TypeScript, runtime adapters, root-level tests, and smoke utilities under `src/` in purpose-specific modules and directories.
- Keep project metadata, documentation, OpenSpec artifacts, and platform deployment manifests in their conventional root or deployment locations; the root-surface constraint applies to TypeScript program entrypoints and implementation files.
- Update Deno tasks, deployment configuration, Docker and systemd commands, tests, and documentation to reference the two-entrypoint contract directly. Deno tasks remain optional developer conveniences rather than runtime interfaces.
- Preserve the existing MCP protocol, hosted configuration, authentication, model-context resolution, transport behavior, and deployment targets.
- **BREAKING**: Remove the public `hosted.ts` and `cloudflare/worker.ts` module paths. Custom deployment definitions or scripts that invoke those files directly must switch to `main.ts serve` or `serverless.ts` respectively.

## Capabilities

### New Capabilities

- `runtime-entrypoints`: Defines the two public runtime entrypoints, their supported startup modes, import-safety requirements, and the root-level TypeScript source layout contract.

### Modified Capabilities

None.

## Impact

- Affects `main.ts`, `hosted.ts`, `cloudflare/worker.ts`, runtime adapters under `src/`, root-level tests, smoke utilities, and their imports.
- Affects `deno.jsonc`, `wrangler.jsonc`, `Dockerfile`, systemd configuration, deployment regression tests, and hosted deployment documentation.
- Changes file paths and process commands for self-hosted and custom Cloudflare integrations but does not change network APIs, MCP tool contracts, environment variable names, or persisted data.
- Requires build and runtime verification for stdio, self-hosted Deno, Deno Deploy, and Cloudflare Workers to ensure the consolidated serverless import graph remains free of Node-only stdio dependencies.
