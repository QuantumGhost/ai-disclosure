# Architecture

AI Disclosure answers one question for a coding agent: *which model is drafting this artifact?* Every harness now
exposes a deterministic pre-run hook, so the answer is injected instead of requested. The repository contains no
server, no network endpoint, and no runtime dependency; it ships three self-contained bundles plus one policy.

## Design goals

- **Deterministic context.** The harness injects the model before the model reads the turn. The policy never asks the
  model to identify itself.
- **One shared core.** Model-context normalization, rendering, and dedupe rules live in `src/core` and are consumed by
  every adapter unchanged.
- **Fail open.** A disclosure aid must never break a user's session: every hook exits `0`, and unknown exceptions keep
  stdout at `{}` while reporting the original error on stderr.
- **Zero install-time dependencies.** Each distribution artifact is a committed ESM bundle that imports only Node.js
  built-ins, so installation never runs a package manager or a build.
- **One policy.** `skills/ai-disclosure/SKILL.md` is the only hand-edited disclosure text; plugin copies are generated
  from it and verified byte for byte.

## Repository layout

```text
src/
  result/                 constrained neverthrow Result aliases and ErrorContext helpers
  core/                   pure model context, renderer, dedupe rules, DedupeStore port
  adapters/
    _pipeline.ts          shared decide-injection pipeline over the DedupeStore port
    _process.ts           hook process edge: stdin, stdout, stderr, exit code, fail-open boundary
    _state_store.ts       the single filesystem DedupeStore implementation and directory resolution
    codex/                Codex payload schema, envelope, entry module
    antigravity/          Antigravity payload schema, envelope, entry module
    pi/                   Pi context projection and extension factory
  eval/                   disclosure evaluation: corpus, grader, report schema, proxy, CLI, runners
scripts/                  one build/sync/check command plus the architecture gate
plugins/
  codex/                  .codex-plugin/plugin.json, hooks/hooks.json, hooks/hook.mjs, skills/ai-disclosure/
  antigravity/            plugin.json, hooks.json, hook.mjs, skills/ai-disclosure/
  pi/                     extension.mjs
skills/ai-disclosure/     the canonical policy
tests/                    integration tests (real filesystem, subprocesses, plugin validators)
```

## Package boundaries and dependency direction

```mermaid
graph TD
  Result["src/result<br/>Result aliases, ErrorContext"]
  Core["src/core<br/>model context, renderer, dedupe"]
  Adapters["src/adapters<br/>codex, antigravity, pi"]
  Eval["src/eval<br/>corpus, grader, runners"]
  Tooling["scripts<br/>build and gates"]
  Tests["tests<br/>integration suites"]

  Core --> Result
  Adapters --> Core
  Adapters --> Result
  Eval --> Adapters
  Eval --> Core
  Eval --> Result
  Tooling --> Eval
  Tooling --> Adapters
  Tests --> Tooling
  Tests --> Eval
  Tests --> Adapters
```

`src/result` is dependency-free locally. `src/core` may depend only on `src/result`. `src/adapters` may depend on both.
Nothing production may depend on `src/eval` or on the tooling tree. `src/result/` and `src/core/` are I/O-pure: they
import no `node:` built-in and read no process or environment state. `scripts/check/architecture.ts` enforces the
direction, the purity, and the `_`-prefixed module privacy rule on every check-in.

## Injection flow

```mermaid
sequenceDiagram
  participant Harness
  participant Entry as Adapter entry (hook.mjs / extension.mjs)
  participant Input as Adapter payload schema
  participant Core as core: normalize + render
  participant Store as DedupeStore (_state_store.ts)
  participant Sink as stdout / system prompt section

  Harness->>Entry: JSON payload on stdin (or before_agent_start event)
  Entry->>Input: decode + schema parse
  alt input or payload failure
    Input-->>Entry: typed input failure
    Entry->>Sink: {}
  else payload parsed
    Input->>Core: ReportedModelContext
    Core->>Core: normalize -> known | unknown_reasoning | unavailable
    Entry->>Store: read(sessionId)
    alt signature matches and not a fresh session
      Entry->>Sink: {}
    else inject
      Core->>Core: renderModelContextInjection(context)
      Entry->>Store: write(sessionId, signature)
      Entry->>Sink: harness envelope with the rendered block
    end
  end
```

Pi has no store and no dedupe: `before_agent_start` assigns
`event.systemPromptOptions.sections["ai_disclosure"]`, and Pi's per-run system-prompt diff replaces the previous block
in place.

## Model context

`ModelContext` is a discriminated union over a native string enum with exactly three states:

- `known` — a model and a reasoning level, both non-null.
- `unknown_reasoning` — a usable model, `reasoningLevel: null`, and an explicit reason that the harness reported no
  level. The name states which field is unknown; the model is always usable in this state.
- `unavailable` — no single model, with a reason: `auto`, `battle_mode`, or `missing`.

`auto` names a routing policy rather than a model, so it is `unavailable` on every harness. Battle mode has no single
model, so it is `unavailable` regardless of the reported name. Any other reported value is preserved verbatim,
including version and effort suffixes. Nothing is inferred from environment variables, repository files, harness
configuration, earlier text, or process identity.

The three context variants are plain TypeScript types, and `normalizeModelContext` is their only constructor, so a
partially populated context is unrepresentable rather than merely rejected.

`renderModelContextInjection` is pure: fixed tags, fixed field order, fixed labels, fixed instruction text. The same
context always produces byte-identical output, and the block names no harness, product, or runtime. A `known` context
also renders the reasoning level; `unknown_reasoning` omits it entirely instead of writing a placeholder:

```text
<ai_disclosure_model_context>
model: gpt-5.1-codex
instructions: Use model verbatim in AI disclosures. Never invent or mention a reasoning level.
</ai_disclosure_model_context>
```

## Per-harness adapters

| Harness | Events | Payload projection | Injection channel | Fresh-session signals |
| --- | --- | --- | --- | --- |
| Codex CLI | `SessionStart`, `UserPromptSubmit` | `session_id`, `model` (always `unknown_reasoning`) | `hookSpecificOutput.additionalContext` | `SessionStart` with `source` = `startup`, `clear`, or `compact` |
| Antigravity | `SessionStart`, `PreInvocation` | `conversationId`, `modelName` verbatim, `isBattleMode` | `injectSteps[].systemMessage.systemMessage` | Every `SessionStart`; `PreInvocation` runs only at `invocationNum === 0` |
| Pi | `before_agent_start` | `ctx.model.id` (no provider prefix), `ctx.thinkingLevel ?? pi.getThinkingLevel()` | `event.systemPromptOptions.sections` | Every run; the section is replaced in place |

Antigravity payloads are protojson, which omits default scalars. `invocationNum` therefore defaults to `0` and
`isBattleMode` to `false`; a schema that required either key would reject ordinary real payloads. `invocationNum` is
per **turn**: `0` on the first invocation of each user turn and `1, 2, …` on follow-up tool rounds. For
`invocationNum > 0` the adapter returns `{}` before any store read or write, so a mid-turn tool round costs no
filesystem access. Because the counter restarts at `0` each turn, a mid-conversation model switch is re-injected at
the next turn.

Pi 1.8.0's extension context exposes `thinkingLevel?: ThinkingLevel` but no `getThinkingLevel()` method; the accessor
lives on the `pi` API object. Calling `ctx.getThinkingLevel()` would be a runtime `TypeError`, so the projection reads
only `ctx.thinkingLevel` and falls back to `api.getThinkingLevel()`. The committed bundle is tested against a context
object that has no such method.

## Dedupe state

`src/core/dedupe.ts` is pure and I/O-free. It owns:

- `parseSessionId`, a strict validation that accepts one bounded identifier over a safe character set and rejects
  empty values, path separators, `..` segments, leading dots, control characters, and over-long values. The accepted
  value is a `SessionId` class instance, so a store can use it as one file-name component without re-checking.
- `computeSignature`, a fixed-position JSON encoding of the injected state.
- `shouldInject`, the decision from a record, a context, and a fresh-session flag.
- `DedupeRecordSchema`, `encodeRecord`, and `parseRecord`.
- `DedupeStore`, the port with `read` and `write` expressed as `ResultAsync`.

`src/adapters/_state_store.ts` is the only implementation. It resolves the first writable candidate directory:

- Codex: `PLUGIN_DATA`, then the OS temp directory `ai-disclosure/state-<uid>`.
- Antigravity: `PLUGIN_DATA`, then `artifactDirectoryPath/scratch/`, then the OS temp directory.
- Pi: no store.

Writes are atomic: write a sibling temp file, `fsync`, then `rename` over the target, so two concurrent hooks can
never interleave partial JSON. A corrupt record reads as no record and is rewritten. The key is the validated session
identifier, never raw stdin, so a payload can never address a path outside the store directory.

## Failure model

Expected failures are `Result` values whose error type extends `ErrorContext` (one native `Error` trace plus ordered
static operation labels). They are classified by the stage that produced them:

```mermaid
flowchart TD
  Stdin["stdin / event"] --> Parse{"payload valid?"}
  Parse -- no --> Empty["stdout {}<br/>exit 0"]
  Parse -- yes --> Dedupe{"state usable?"}
  Dedupe -- "no (invalid id or store failure)" --> Diagnostic["stderr: one static diagnostic"]
  Diagnostic --> Inject["stdout: rendered block<br/>exit 0"]
  Dedupe -- yes --> Decision{"should inject?"}
  Decision -- no --> Empty
  Decision -- yes --> Inject
  Inject --> Edge{"unknown exception?"}
  Edge -- yes --> FailOpen["stdout {}<br/>stderr: original Error<br/>exit 0"]
```

- Input/payload failures cannot be attributed to a session, so nothing is injected.
- Dedupe/state failures happen after the model context parsed cleanly, so the adapter skips persistence, writes one
  static diagnostic on stderr, and still injects.
- Unknown exceptions reach `runHookProcess`, which keeps stdout exactly `{}`, exits `0`, and reports the original
  `Error` message and stack on stderr.

stdout carries only the harness envelope. stderr never carries stdin payloads, credentials, identifiers, or other
external input.

## Bundling and distribution

`scripts/build.ts` declares three targets and the shared settings:

| Entry module | Committed bundle |
| --- | --- |
| `src/adapters/codex/cli.ts` | `plugins/codex/hooks/hook.mjs` |
| `src/adapters/antigravity/cli.ts` | `plugins/antigravity/hook.mjs` |
| `src/adapters/pi/extension.ts` | `plugins/pi/extension.mjs` |

Output is unminified ESM for `platform: node`, `target: node22`, with no source map and no legal comments, so the same
sources always produce the same bytes. Every bundle imports only `node:` built-ins.

The adapters validate their runtime payloads with `zod/mini`, the tree-shakable entry point of the same pinned `zod`
package. Only the fields a hook actually reads are bundled, which keeps the Codex and Antigravity hooks under 80 KB
and lets the Pi extension avoid both `zod` and `neverthrow` entirely at about 4 KB.

`pnpm run build` rebuilds every bundle and then synchronizes the policy copies. `pnpm run check:bundles` runs the same
module with `--check`: it rebuilds into `temp/bundles/`, compares each committed bundle byte for byte, verifies the
import set, and verifies that each plugin policy copy is byte-identical to `skills/ai-disclosure/SKILL.md`.

The Codex plugin declares `skills: "./skills/"` and `hooks: "./hooks/hooks.json"` and no MCP server. The Antigravity
plugin keeps `plugin.json` and `hooks.json` at the plugin root and declares `"name": "ai-disclosure"`. The Pi package
is the repository root itself, declared through `package.json`'s `pi` field.

## Retired components

The hosted MCP server, both transports, JWT and static-token authentication, rate limiting, hosted telemetry, the
Deno runtime and its lint plugin, the deployment targets, and every deployment workflow are deleted. There is no
compatibility shim; the install paths above replace them. The deleted capabilities keep one retirement guard each in
their OpenSpec specs so a reintroduction appears as a spec change.

## Evaluation

The previous change measured whether a model chose to call a tool. That question disappears with the tool, so the
evaluation measures the end-to-end output instead.

`src/eval` is a package with a pure center and an imperative edge:

| Module | Role | Coverage |
| --- | --- | --- |
| `_corpus.ts` | Revisioned corpus; every fallback case is derived from its positive pair | unit |
| `_grader.ts` | Deterministic, model-free grading over exact disclosure units | unit |
| `_report.ts` | Versioned sanitized report schema and aggregation | unit |
| `_proxy.ts` | `scutil --proxy` parser and proxy-environment resolution | unit |
| `_cli.ts` | Argument parsing, report paths, console summary | unit |
| `_trial.ts` | Grades one observed transcript into a report record | unit |
| `_runners/_args.ts` | Argument vectors, config filtering, hook-trust and transcript parsers | unit |
| `_runners/_workspace.ts` | Isolated roots, credential staging, subprocess execution, system proxy, harness version | integration |
| `_runners/_execution.ts` | Shared trial execution and operational-failure projection | excluded (live runners) |
| `_runners/{codex,antigravity,pi}.ts` | Live harness trials | excluded (credentials and network) |
| `run.ts` | Evaluation command entry | excluded (process edge) |

The corpus holds fourteen cases: six positive cases covering every fixed disclosure form, one model-free fallback case
derived from each of them, and two negative cases that must stay disclosure-free. A fallback case inherits its paired
prompt by reference, so the two variants can never drift apart.

The grader compares discrete units only — the exact expected line with the expected model, the exact model-free line,
or the absence of a disclosure line — and it inspects only lines that start with the fixed disclosure or trailer
prefixes, so technical prose that mentions a model can never be scored as a guessed model. It requires exactly one
disclosure line, so echoing a stale draft alongside a corrected line fails. It also removes the reported model from
the text before the harness-name rule, so a model identifier such as `gpt-5.1-codex` is never mistaken for a harness
mention.

Each runner creates one isolated root, stages credentials by symlink or copy without reading them, and deletes the root
in a `finally` block. Codex registers the local marketplace and installs the plugin, reads the hook trust hashes from
the app server's `hooks/list` response, and persists `[hooks.state.<key>]` so a non-interactive `codex exec --json`
executes the hook; its fallback variant removes those tables. Antigravity copies the plugin into two workspaces and
removes `hooks.json` from the fallback one; its temporary `HOME` links the login keychain and stages the existing
`~/.gemini` configuration. Pi passes its temp `--agent-dir` and the canonical `--skill`, adding
`-e plugins/pi/extension.mjs` only for injected trials.

Reports are written under ignored `temp/`, record the corpus revision, harness version, graded model, per-case
verdicts, closed failure reasons, and separately reported operational failures, and never contain a prompt, a
response body, a path, an environment value, or harness stderr. Grading and all pure helpers are unit-tested; the live
runners need credentials and network access, stay out of `pnpm test`, and stay outside both coverage thresholds. The
verified runs for this change are tabulated in the README.
