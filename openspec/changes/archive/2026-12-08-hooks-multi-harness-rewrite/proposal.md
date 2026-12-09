## Why

Attribution is now a first-class concern for every coding agent, not only Codex. The repository still answers it with
a Deno MCP server that a model must decide to call, plus a hosted deployment stack (Deno Deploy, Cloudflare Workers,
Wrangler, containers, systemd, Caddy, JWT auth, hosted telemetry) that exists only to serve that single call. The
previous change's evaluation showed that tool selection is the weak link: capable models answer "what model are you?"
from self-identification instead of calling the tool, so disclosure text silently loses or guesses the model name.

Hooks remove that guess. Codex CLI 0.172.0, Google Antigravity 1.5.26, and Pi 1.8.0 all expose a deterministic
pre-run or pre-invocation hook, so the harness itself can inject authoritative model context into the prompt before
any model reply. That makes the MCP surface, the hosted infrastructure, and the Deno runtime unnecessary, and it lets
one neutral disclosure policy serve three harnesses instead of one.

## What Changes

- Replace the MCP server, both transports, the hosted handlers, all deployment targets, and the Deno runtime with a
  Node.js (>= 22.19) + TypeScript + pnpm repository that ships prebuilt single-file ESM hook bundles, so users never
  build anything.
- Introduce a portable `src/core/` domain that normalizes harness-reported model context into three explicit states,
  renders one deterministic injection block, and deduplicates injection per session.
- Introduce thin harness adapters for Codex (`SessionStart`, `UserPromptSubmit`), Antigravity (`SessionStart`,
  `PreInvocation`), and Pi (`before_agent_start`), each with its own input schema and output envelope.
- Rewrite the canonical skill policy into harness-neutral wording that names no harness and no reasoning level by
  default, and that falls back to model-free disclosure instead of guessing.
- Distribute the policy and hooks as three installable packages with zero user build step: a Codex plugin, an
  Antigravity plugin, and a Pi package declared in the root `package.json`.
- Replace the Codex-only tool-selection evaluation with a multi-harness, end-to-end disclosure evaluation that shares
  one labelled corpus and one deterministic grader.
- Retire the hosted MCP deployment, the two-root-entrypoint runtime layout, the hosted-MCP Codex plugin distribution,
  and the MCP tool-selection evaluation.
- Retarget the engineering standards (type safety, module boundaries, error handling, tests, dependencies) from Deno
  lint and Deno test to Biome, Vitest, esbuild, a repository-local architecture gate, and one pinned TypeScript
  tooling loader.

## Capabilities

### New Capabilities

- `ai-disclosure-policy`: Defines the canonical harness-neutral disclosure wording, the model-free fallbacks, and the
  rule that the model name comes only from injected authoritative context.
- `multi-harness-plugin-distribution`: Defines the Codex, Antigravity, and Pi distribution layout, the zero-build
  install paths, canonical skill synchronization, bundle freshness, and the Codex hook-trust caveat.
- `harness-disclosure-evaluation`: Defines the shared labelled corpus, the deterministic grader, the per-harness
  runners, and the sanitized report format for end-to-end disclosure evaluation.

### Modified Capabilities

- `coding-agent-model-context`: Replaces the MCP tool contract with a hooks-based three-state model context, structured
  injection rendering, and session-level injection deduplication.
- `source-package-architecture`: Replaces the Deno/Cloudflare package graph with `result`, `core`, `adapters`, and
  `eval` packages and their dependency direction.
- `module-boundaries`: Replaces Deno lint plugin enforcement with the repository-local architecture gate while keeping
  the `_`-prefixed private-module rule.
- `typescript-type-safety`: Retargets every type-safety rule from Deno lint to Biome plus the repository architecture
  gate.
- `explicit-error-handling`: Replaces hosted and process-boundary projections with hook-process projections and adds
  the fail-open hook contract.
- `test-suite-organization`: Retargets the unit and integration split, tasks, and coverage profile locations from Deno
  to Vitest.
- `dependency-management`: Retargets manifest, lockfile, and audit rules from `deno.jsonc` and `deno.lock` to
  `package.json` and `pnpm-lock.yaml`, relies on `.npmrc` `engine-strict=true` for the Node.js baseline and on
  `pnpm outdated` for freshness instead of hand-rolled checkers, and adds the pinned TypeScript tooling loader.

### Retired Capabilities

- `hosted-mcp-deployment`: Every requirement is removed; one retirement guard remains.
- `runtime-entrypoints`: Every requirement is removed; one retirement guard remains.
- `codex-plugin-distribution`: Every requirement is removed; one retirement guard remains.
- `model-context-tool-selection-evaluation`: Every requirement is removed; one retirement guard remains.

## Impact

- Deletes `main.ts`, `serverless.ts`, `deno.jsonc`, `deno.lock`, `wrangler.jsonc`, `Dockerfile`, the `deploy/` stack,
  and the MCP, hosted, process, deployment, and smoke source packages.
- Deletes the legacy distribution remnants: `plugins/.mcp.json`, `plugins/.codex-plugin/`, `plugins/skills/`, the empty
  root `.codex-plugin/`, and `.github/workflows/deploy-hosted.yml`.
- Adds `package.json`, `pnpm-lock.yaml`, `tsconfig.json`, `biome.json`, `.npmrc`, `vitest.config.ts`, one
  `scripts/build.ts`, the architecture gate, `src/result/`, `src/core/`, `src/adapters/`, `src/eval/`, `plugins/codex/`,
  `plugins/antigravity/`, and `plugins/pi/`.
- Replaces the MCP-based skill instructions in `skills/ai-disclosure/SKILL.md`; the plugin copies become generated,
  byte-identical artifacts.
- Removes the public hosted endpoint, the bearer/JWT authentication surface, and hosted telemetry. Existing users of
  the hosted MCP endpoint must move to a hook-based install.
- Rewrites `README.md`, `ARCHITECTURE.md`, and `CONTRIBUTING.md` validation commands; `AGENTS.md` continues to point
  at `CONTRIBUTING.md`.
- Requires no new framework; the added dependencies are `zod`, `neverthrow`, `vitest`, `@vitest/coverage-v8`,
  `@biomejs/biome`, `esbuild`, `tsx`, `typescript`, `@types/node`, and no runtime dependency for any shipped bundle.
