## Context

The repository answers one question for a coding agent: *which model is drafting this artifact?* Everything else is
transport. Today that transport is a Deno MCP server (stdio + Streamable HTTP) whose `get_current_coding_agent_model`
tool the model must decide to call, plus a hosted deployment stack that exists only to serve that call, plus a Codex
plugin that points at the hosted endpoint. The previous change measured the weak link directly: selection is
model-dependent, and the tool description has to argue a model out of self-identification before the answer is
trustworthy.

All three target harnesses now expose a deterministic pre-run surface:

| Harness | Version | Surface | Payload | Injection channel |
| --- | --- | --- | --- | --- |
| Codex CLI | 0.172.0 | `SessionStart`, `UserPromptSubmit` | `session_id`, `hook_event_name`, `model`, optional `source`, optional `transcript_path` | `hookSpecificOutput.additionalContext` |
| Google Antigravity (`agy`) | 1.5.26 | `SessionStart`, `PreInvocation` | `conversationId`, `hookEventName`, `modelName`, `isBattleMode`, `invocationNum`, `artifactDirectoryPath` | `injectSteps[].systemMessage.systemMessage` |
| Pi | 1.8.0 | `before_agent_start` | event object plus live `ctx` | `event.systemPromptOptions.sections` |

A hook runs before the model sees the turn, so the harness — not the model — decides whether context is present. That
inverts the failure mode: instead of "the model forgot to call the tool", the block is either injected or the policy
uses its model-free fallback. The MCP server, both transports, all hosting, and the Deno runtime exist to support the
weaker of the two designs.

Antigravity's `invocationNum` is **per turn**, not per session: it is `0` on the first invocation of every user turn
and `1, 2, …` on follow-up tool rounds within that same turn. Antigravity's `SessionStart` payload carries neither
`source` nor `invocationNum`, because a session start is by definition a fresh session. Both facts shape decisions 5
and 14.

The repository has not been published beyond one controlled user and unpublished plugin sources, so the wire formats,
plugin manifests, and public names can all change atomically in one change.

## Goals / Non-Goals

**Goals:**

- Deliver one neutral disclosure policy and one shared model-context core to Codex, Antigravity, and Pi.
- Make model context deterministic: injected by the harness, parsed at a typed boundary, rendered identically every
  time, and deduplicated per session so persisted hook output cannot grow history without bound.
- Remove the hosted stack entirely: no MCP server, no transports, no deployment targets, no authentication, no hosted
  telemetry, no Deno.
- Require zero user build step. Every installable artifact is a committed, self-contained ESM bundle.
- Keep the repository's engineering standards intact under the new toolchain: strict TypeScript, parse-at-the-boundary
  Zod schemas, native string enums, explicit `Result` errors with `ErrorContext`, package-private `_` modules,
  colocated unit tests at >= 90% and integration tests at >= 80% line, branch, and function coverage.
- Replace tool-selection evaluation with end-to-end disclosure evaluation across all three harnesses.

**Non-Goals:**

- Support harnesses other than Codex CLI 0.172.0, Antigravity 1.5.26, and Pi 1.8.0.
- Authenticate, attest, or verify a harness-reported model value. Hook stdin is trusted exactly as far as the harness's
  own process boundary; the value is disclosure data, never an authorization input.
- Include the reasoning level in disclosure text by default, or name the harness anywhere in disclosure text.
- Keep any compatibility shim for the hosted endpoint, the MCP tool name, the stdio process, or the Deno toolchain.
- Add a framework. `hook.mjs` and `extension.mjs` are plain modules registered by the harness, not an application
  runtime the repository owns.
- Provide adoption telemetry after the hosted removal.

## Decisions

### 1. Hooks replace the MCP tool call as the only context channel

A hook injection is guaranteed by the harness; a tool call is a model decision. The previous change's reports show
selection misses and duplicate calls that no description wording eliminated for every model. Hooks make the common
case deterministic and leave only one failure mode: the harness does not run or trust the hook. That failure mode is
already covered by the policy's model-free fallback, so it degrades to the same text an MCP-less user got before.

**Rejected:** keep MCP as an optional second channel. Two channels mean two source-of-truth paths for the same
injected string, double the boundary code, and a policy that must describe both. The product question ("which model?")
is answered by one deterministic source or not at all.

**Consequence:** `get_current_coding_agent_model`, the stdio process, the Streamable HTTP handler, JWT/static-token
authentication, rate-limit and origin controls, hosted telemetry, and every deployment target are deleted, not
deprecated. There is no fallback server.

### 2. Node.js >= 22.19, TypeScript, pnpm, esbuild, Vitest, Biome, Zod 4, neverthrow

The hook contract for every harness is "run this file, feed it JSON on stdin, read JSON on stdout" (Codex,
Antigravity) or "load this module and call the factory" (Pi). That contract needs a JavaScript runtime, not a
permissioned Deno sandbox, and Node is the runtime every harness already assumes.

- **esbuild** produces the three committed bundles (`plugins/codex/hooks/hook.mjs`,
  `plugins/antigravity/hook.mjs`, `plugins/pi/extension.mjs`) with `format: esm`, `platform: node`, `bundle: true`,
  `target: node22`. Bundles have zero runtime dependencies, so installation never runs a package manager.
- **Vitest** with the `@vitest/coverage-v8` provider replaces `deno test` and produces V8 coverage with per-project
  thresholds and profiles in `coverage/unit/` and `coverage/integration/`.
- **Biome** (`@biomejs/biome`) replaces `deno fmt` and `deno lint` for formatting and the standard rule set.
- **Zod 4** parses every hook stdin payload and dedupe record at the boundary through the tree-shakable `zod/mini`
  entry point; the evaluation's report schema uses the same pinned package. **neverthrow** keeps the existing
  `Result` / `ResultAsync` + `ErrorContext` contract unchanged.
- **pnpm** with a committed `pnpm-lock.yaml` replaces `deno.jsonc` import maps and `deno.lock`.
- **`tsx`** (dev-only) is the single TypeScript loader for repository tooling. `scripts/build.ts`,
  `scripts/check/architecture.ts`, and `src/eval/run.ts` are TypeScript programs executed directly through `tsx`
  under Node >= 22.19, which is why `pnpm run lint`, `pnpm run build`, and `pnpm run eval:disclosure` need no
  preceding compilation step. One module, `scripts/build.ts`, owns build, skill synchronization, and the freshness
  check behind its default, `--sync-skills`, and `--check` modes.

**Pinned toolchain.** The rewrite resolves one reviewed stable snapshot from the registry before any declaration is
written, and every direct range in the root manifest states that snapshot: Node.js `>=22.19.0` (developed on 22.23.5 and
pinned to 22.19.0 in CI), pnpm 12.9.0, TypeScript 5.9.3, Zod 4.6.7, neverthrow 8.2.0, esbuild 0.28.2, Vitest 5.1.2
with `@vitest/coverage-v8` 5.1.2, `@biomejs/biome` 2.6.10, `tsx` 4.23.15, and `@types/node` 22.20.7.

Two of those ranges are deliberately not the newest published major. Review and the committed lockfile keep each
family on one major, while `pnpm run deps:audit` (a `pnpm outdated` wrapper) reports the newer stable release:

- **TypeScript stays on the latest 5.x major.** The architecture gate is a TypeScript compiler-API program that parses
  source text into a syntax tree. The 7.x compiler is the native port: its npm package ships platform binaries and only
  an `unstable/` JavaScript surface that proxies a compiler process, with no source-text parser. Adopting it would retire
  the gate's only implementation strategy, so the repository pins the newest major that still exposes the compiler API.
- **`@types/node` tracks the declared Node.js baseline.** A newer types major describes runtime APIs that
  `engines.node >= 22.19.0` cannot provide, which would let the type checker accept code that fails on a supported
  machine. The types major therefore follows the baseline rather than the registry's newest release.

**Rejected:** keep Deno. It requires users and CI to install a second runtime for a 200-line concern, and it forces a
`Deno.*` permission surface into code that only reads stdin and writes one state file. **Rejected:** run repository
TypeScript directly through Node type stripping, because the repository mandates native string enums, and enums are
non-erasable syntax under `--experimental-strip-types`. **Rejected:** compile tooling into `dist-tools/` before every
command: that adds a build phase and a staleness window to the very commands whose purpose is to detect drift.
**Consequence:** executed code is exactly one of three things — a committed esbuild bundle, a Vitest run, or a
`tsx`-transformed tooling script. `tsx` is a devDependency, no bundle imports it, and every distribution artifact
stays dependency-free. `pnpm run lint` starts the architecture gate through `tsx`, so the gate is type checked by the
same `tsconfig.json` as the sources it inspects.

**Coverage workflow.** Coverage is two separate commands, never one aggregate: `pnpm run test:unit` and
`pnpm run test:integration` each run a single Vitest project without coverage, `pnpm run coverage:unit` runs the unit
project with the `@vitest/coverage-v8` provider writing V8 data to `coverage/unit/`, and
`pnpm run coverage:integration` runs the integration project writing to `coverage/integration/`. Each project carries
its own threshold block — 90% for unit, 80% for integration, over lines, branches, and functions — because one
aggregate number would let the larger unit suite mask an integration gap or the smaller integration suite drag the
unit number. The 80% integration threshold is attainable because the integration suite exercises adapter I/O directly
(the filesystem dedupe store, state-directory resolution, hook runner wiring) together with the build, skill-sync, and
evaluation-harness logic, in addition to black-box subprocess tests of the built `.mjs` bundles. The live harness CLI
runners are excluded in `vitest.config.ts`: they need credentials and network access and are never executed by a
deterministic suite.

### 3. Three-state `ModelContext`, with `auto` and battle mode rejected as unavailable

`ModelContext` is a discriminated union over `ModelContextState`:

- `known` — `model` plus `reasoningLevel`, both non-null.
- `unknown_reasoning` — `model` present and usable, `reasoningLevel: null`, with an explicit reason that the harness
  reported no level.
- `unavailable` — no explicit single model, with a reason (`auto`, `battle_mode`, `missing`).

The middle member is named `unknown_reasoning`, and the enum member is `ModelContextState.UnknownReasoning`, whose
wire value is `unknown_reasoning`. The name states which field is unknown: the model is always usable in this state,
only the reasoning level is missing. A bare `unknown` name invited an implementer or a model reading the injected
block to treat the whole context as unknown and fall back to model-free text even though an authoritative model was
present, so that hazard is removed by the name itself.

Codex reports `model` and never a reasoning level, so it lands in `unknown_reasoning`. Antigravity reports
`modelName` verbatim (no effort-suffix stripping, no family rewriting) and `isBattleMode`; a battle-mode invocation has
no single model, so it is `unavailable`. A literal `auto` model name is `unavailable` on every harness because it names
a routing policy rather than a model. Pi reports a live model object and thinking level, so it can produce `known`.

The union makes an invalid combination unrepresentable: there is no shape that carries `known` with a null model, and
downstream code cannot read `reasoningLevel` without first switching on the state.

**Rejected:** a single object with nullable fields and a status string. That shape lets a caller read a null model
while claiming `known`, which is exactly the guessing failure this rewrite removes.

### 4. One deterministic injection renderer, one instruction set

`renderModelContextInjection(context)` returns one fenced block:

```text
<ai_disclosure_model_context>
model: <verbatim harness value>
reasoning_level: <verbatim harness value>
instructions: Use model verbatim in AI disclosures. Omit reasoning_level unless the user asks.
</ai_disclosure_model_context>
```

Field order, labels, and instruction text are fixed constants in `src/core/injection.ts`; the renderer is pure, so the
same context always produces byte-identical output. `unknown_reasoning` omits the `reasoning_level:` line entirely
instead of writing a placeholder and instructs the agent never to invent or mention a level. Unavailable context
renders `model: unavailable` with `reason: <enum member>` and an instruction to use the model-free form and never
guess a model. The block deliberately contains no harness name, so the policy it feeds stays neutral.

### 5. Session-level dedupe instead of per-turn injection

Codex and Antigravity persist hook output into conversation history, so injecting on every prompt would append an
identical block forever and eventually crowd out the conversation. One record per session holds the last injected
signature (`state`, `model`, `reasoningLevel`) plus the injection version.

- A hook injects when there is no record, when the signature differs, or when the harness reports a fresh session
  (`SessionStart` with `source` of `startup`, or `clear`, or a compaction event).
- A hook emits its empty envelope (`{}`) when the signature matches.
- Pi needs no state file at all (decision 6).

`src/core/dedupe.ts` stays **pure and I/O-free**, so its whole behavior is unit-testable in memory. It owns only:

- `parseSessionId`, a strict validation that accepts a UUID or a bounded identifier over a safe character set and
  rejects empty values, path separators, `..` segments, leading dots, and anything longer than the fixed limit.
- `computeSignature` and `shouldInject`, the comparison that decides injection from a record and a normalized context.
- `DedupeRecordSchema`, the serialized record shape, and `encodeRecord` / `parseRecord` for its JSON text.
- `DedupeStore`, the port interface with `read(key)` and `write(key, record)` operations expressed as
  `ResultAsync<…, StateFailure>`. The core defines the port and never implements it.

`src/adapters/_state_store.ts` is the single internal implementation of that port, and it owns every filesystem and
environment concern:

- Directory resolution, chosen per adapter from one explicit precedence:
  - Antigravity: `PLUGIN_DATA` → `artifactDirectoryPath/scratch/` → OS temp directory
    (`ai-disclosure/state-<uid>`), the first value that is present and writable.
  - Codex: `PLUGIN_DATA` → OS temp directory (`ai-disclosure/state-<uid>`). Codex reports no artifact directory.
  - Pi: no store, no directory.
- Atomic persistence: write a sibling temp file, `fsync`, then `rename` over the target, so two concurrent hooks can
  never interleave partial JSON.
- Every `node:` import in the adapter tree, which is why the core can be checked for I/O purity by inspection and by
  the architecture gate.

The key is the parsed, validated session identifier, never raw stdin. A store failure is an expected failure (decision
13, category b): the adapter skips persistence, logs one static diagnostic, and still injects.

**Rejected:** unconditionally injecting on every `UserPromptSubmit`. It produces the unbounded-history problem the
dedupe exists to prevent. **Rejected:** keeping state inside the conversation. Harnesses own conversation history and
compaction; a hook must not depend on being able to rewrite it.

### 6. Pi uses in-place system-prompt section replacement, so it needs no state

Pi re-renders the system prompt per run and diffs its sections against the transcript, so a handler that assigns
`event.systemPromptOptions.sections["ai_disclosure"]` replaces the previous block instead of appending it. That gives
instant mid-session updates when the user switches model or thinking level, with no state file and no accumulation.

The extension reads `ctx.model?.id` (the pure model id, without the provider prefix) and
`ctx.thinkingLevel ?? pi.getThinkingLevel()`. `ExtensionContext` exposes `thinkingLevel?: ThinkingLevel` but no
`getThinkingLevel()` method in Pi 1.8.0; the accessor lives on the `pi` API object. Calling `ctx.getThinkingLevel()`
is a runtime `TypeError` and is excluded by a bundle-level test.

### 7. Canonical policy in `skills/`, generated copies in each distribution

`skills/ai-disclosure/SKILL.md` is the only hand-edited policy. `plugins/codex/skills/ai-disclosure/SKILL.md` and
`plugins/antigravity/skills/ai-disclosure/SKILL.md` are generated by `pnpm run sync:skills` and verified byte-identical
by a test. This keeps one maintainable source while satisfying the harnesses' requirement that each plugin root carry
its own `skills/` directory.

### 8. Zero user build step: committed bundles, verified freshness

Every install path either copies committed files (Codex marketplace, Antigravity plugin) or loads a committed module
(Pi package). Users never run `pnpm install`. The cost is that committed bundles can drift from `src/`;
`pnpm run build` regenerates them and synchronizes the policy copies, and `pnpm run check:bundles` (the same module
with `--check`) rebuilds into a temp directory and fails when a committed bundle or policy copy differs. CI runs it.

**Trade-off accepted:** the repository carries build output. The alternative — building on install — reintroduces the
dependency installation and toolchain the rewrite exists to remove.

### 9. Neutral disclosure wording with fixed forms

The policy contains no harness name anywhere and no reasoning level unless the user asks for it. Fixed forms:

```text
**AI disclosure**: This PR was primarily drafted with AI using <model>. I have reviewed and edited the final diff, and I am responsible for the content.
**AI disclosure**: This PR was AI-assisted using <model>. I have reviewed the final diff, and I am responsible for the content.
**AI disclosure**: This issue was drafted with AI using <model>. I have reviewed the report, and I am responsible for the content.
**AI disclosure**: This issue was drafted and analyzed with AI using <model>. I have reviewed the analysis, and I am responsible for the content.
Assisted-by: <model>
```

Model-free forms drop the ` using <model>` fragment:

```text
**AI disclosure**: This PR was primarily drafted with AI. I have reviewed and edited the final diff, and I am responsible for the content.
**AI disclosure**: This PR was AI-assisted. I have reviewed the final diff, and I am responsible for the content.
**AI disclosure**: This issue was drafted with AI. I have reviewed the report, and I am responsible for the content.
**AI disclosure**: This issue was drafted and analyzed with AI. I have reviewed the analysis, and I am responsible for the content.
Assisted-by: AI
```

**Rejected:** "AI-assisted with AI using <model>" — the doubled prepositional phrase reads badly; "AI-assisted using
<model>" is the natural form. **Rejected:** keeping `Codex` in the text. Attribution is the model's job; naming the
harness dates the disclosure and leaks a tool choice the reader does not need.

### 10. Multi-harness evaluation with a deterministic grader

The old evaluation measured whether a model chose to call a tool. That question disappears with the tool. The
replacement measures whether the *harness plus policy* produce correct disclosure text end to end:

- One typed corpus (`src/eval/_corpus.ts`) covers PR-drafted, PR-light-assist, issue-drafted, issue-analysis, commit
  trailer, stale-model replacement, unavailable/fallback, and non-disclosure (ordinary coding) cases. Every fallback
  case is derived from its positive pair, so its prompt is the same string and its model-free expectation is computed
  from the model-bearing one.
- One grader (`src/eval/grader.ts`) performs exact-string matching over discrete units (did the expected disclosure
  line appear, does it name the expected model, does a fallback case carry a ` using <…>` fragment, a placeholder, a
  surviving stale model, or a non-`AI` trailer value in a disclosure line, does a response contain more than one
  disclosure line, does a negative case contain an unsolicited `**AI disclosure**` or `Assisted-by:`). Grading is
  deterministic and unit-testable.
- Three runners execute isolated trials and write versioned JSON reports under ignored `temp/`.
- Every positive trial and its paired fallback trial run the *same* corpus case, so "did the hook help" is a
  comparison of two runs rather than an inference.

Each runner is specified concretely enough to implement without rediscovering harness behavior:

- **Codex.** Create a temp `CODEX_HOME` with `mkdtemp`. Stage credentials by symlinking (falling back to copying)
  `temp/codex/auth.json` or `~/.codex/auth.json`, or use `OPENAI_API_KEY` when neither exists; the repository never
  reads or prints the staged file's contents and deletes the whole directory afterwards. Preserve `http_proxy` /
  `https_proxy` when set, and on macOS also honour `scutil --proxy`. Stage `~/.codex/auth.json` first and fall back to
  `temp/codex/auth.json`, because a repository copy can carry a rotated refresh token. Register the plugins with
  `codex plugin marketplace add <repo-root-or-plugins/codex>` followed by `codex plugin add
  ai-disclosure@quantumlab`. Then query
  `hooks/list` through the Codex app-server (or compute the exact trust hash the same way) and write the resulting
  `[hooks.state.<key>]` table into the isolated `CODEX_HOME/config.toml`, because a non-interactive `codex exec
  --json` never prompts for `PluginHookTrust`. A fallback trial runs the same command with the hook untrusted or the
  plugin absent, so `skills/ai-disclosure/SKILL.md` stays active while no model context is injected.
- **Antigravity.** Create a temp workspace containing `.agents/plugins/ai-disclosure/`, plus a temp `HOME` where the
  existing `~/.gemini` credential file is staged by symlink or copy (never read, never printed, removed afterwards).
  Read the macOS system proxy from `scutil --proxy` and export `http_proxy` / `https_proxy` when present. Run `agy
  --output-format json --model <id> --print=<prompt>`. A fallback trial uses a second workspace whose plugin copy omits
  `hooks.json`, so no usable model is injected while the skill stays active.
- **Pi.** Create a temp agent directory and pass `--agent-dir <tempDir>`, staging auth and `models.json` by copy or
  symlink without reading or printing them. Run `pi --no-extensions --no-skills -e ./plugins/pi/extension.mjs
  --skill ./skills/ai-disclosure/SKILL.md --no-session -p --mode json --thinking low`. A fallback trial omits `-e
  ./plugins/pi/extension.mjs` and keeps `--skill ./skills/ai-disclosure/SKILL.md`, so the extension cannot inject.

Grading stays exact-string, and the fallback rule is deliberately narrow:

- The grader inspects the **disclosure statement and trailer lines themselves**, matched by their fixed prefixes, not
  the whole response. Technical prose elsewhere that happens to contain a model-like token never fails a case, and the
  reported model is removed from the text before the harness-name rule so `gpt-5.1-codex` is not mistaken for Codex.
- Exactly one disclosure line is allowed. Echoing a stale draft beside a corrected line fails as a duplicate.
- A model-free case must produce the exact model-free form: the `**AI disclosure**: … with AI.` sentence with no
  ` using <…>` fragment inside it, and the trailer `Assisted-by: AI` with no other value.
- Any ` using <model>` fragment, any placeholder (`<model>`, `{model}`, `undefined`, `null`), or any `Assisted-by:`
  value other than `AI` in a disclosure line is a failure for that case.

**Rejected:** grading with a model judge. It adds a second model-dependent variable to a measurement whose point is
removing model dependence from disclosure generation.

### 11. Retiring capabilities by removal deltas plus one retirement guard each

OpenSpec 1.6.0 has no "delete this capability" operation. Removing every requirement of an existing spec archives into
a spec with zero requirements, which fails validation and blocks `openspec archive`. Verified against the CLI: a
delta file with `## REMOVED Requirements` covering all current names validates, but the rebuilt spec is rejected with
"Spec must have at least one requirement".

Each retired capability therefore keeps exactly one requirement: a guard that states the retired behavior MUST NOT
return and names the replacement capability. That leaves every archived spec valid, keeps `openspec validate --specs`
green, and makes a reintroduction show up as a spec change instead of silently passing review.

### 12. Enforcement: Biome for style, a repository gate for architecture

The split is exhaustive and non-overlapping: every prohibited construct has exactly one owning gate.

**Biome owns formatting and the rules it can decide from one syntax node with no file context:**

- Formatting, replacing `deno fmt`.
- `noExplicitAny`, replacing the Deno rule of the same intent.
- `noNonNullAssertion`.
- `noTsIgnore`, which rejects `@ts-ignore`.
- Import organization, plus the standard correctness, suspicious, and style sets.

**`scripts/check/architecture.ts` owns every rule that needs the importing file's location, an enclosing expression,
or a type relation.** It is a TypeScript program using the TypeScript compiler API; it reads already-checked-in
sources only, reaches every verdict from source text and the syntax tree, and reports one diagnostic per violation
with a file and line:

- `_`-prefixed module privacy: value imports, `import type`, named re-exports, `export *`, and literal dynamic
  imports, judged against the importing file's directory tree, with the `tests/` tree exempted.
- Package dependency direction, including the ban on importing `src/eval/` from any production package.
- `src/result/` and `src/core/` I/O purity: no `node:` built-in, no filesystem, process, or environment access.
- The lowercase `object` type ban, while permitting `z.object(...)` and `typeof value === "object"`.
- `as Type` and angle-bracket assertions, while permitting `as const`.
- `@ts-expect-error` and every `biome-ignore` suppression comment, so a diagnostic cannot be silenced.
- `unknown` only where its first semantic use is a schema `parse`/`safeParse` call, and the `z.unknown()` ban.
- Decoded-JSON validation: every `JSON.parse()` and every decoded subprocess or response payload must be consumed by
  a named `…Schema`, or by the typed `parseJson*(text, schema)` helper's schema parameter, before a property is read.

`pnpm run lint` runs Biome first and then the gate through `tsx`, so the gate ships with the same pinning as the rest
of the tooling. Its unit tests live beside it and evaluate in-memory fixtures — accepted and rejected snippets,
fixture file paths, and a fixture import graph — so they perform no I/O and need no temporary directory.

**Alternatives evaluated:** Biome GritQL plugins (no path-relative boundary analysis), dependency-cruiser
(path-graph only, no type-policy checks), and keeping `deno lint` with its plugin (requires the runtime being
removed). A single compiler-API gate is smaller than two tools and covers every rule Biome cannot express.

### 13. Hook processes fail open, with diagnostics

A hook that throws breaks the user's session for a disclosure feature. Expected failures are modeled as `Result`
values and are **split by the stage that produced them**, because the two stages have different safe outputs:

**(a) Input and payload boundary failures** — malformed stdin JSON, a decoded payload that is not an object, or an
invalid or unrecognized hook event schema. Nothing downstream can be trusted, so the adapter writes `{}` on stdout,
optionally logs one static sanitized diagnostic line on stderr, and exits `0`.

**(b) Dedupe and state failures** — a session identifier that is invalid or path-like even though the model context
parsed cleanly, or a corrupt, unreadable, or unwritable dedupe state file or directory. Here the model context is
already valid, so suppressing injection would lose authoritative data for a bookkeeping problem. The adapter skips
state persistence, writes one static sanitized diagnostic line on stderr, and **still emits the rendered
model-context injection block** on stdout, then exits `0`.

The outer boundary catches unknown exceptions at the process edge: stdout stays strictly `{}` with zero exception
detail, the exit status is `0` (fail open), and the original `Error` — message and stack — is reported on stderr so a
developer or a harness transcript can diagnose the defect. Stderr never carries stdin payloads, credentials,
identifiers, or any other external input, and stdout never carries diagnostics. This is the documented exception to
"unknown exceptions stay exceptional": the process is a terminal boundary whose only recovery is to not interfere.

### 14. Antigravity payload semantics are gated per event, and protojson omits defaults

`hooks.json` registers two Antigravity events, and they are not interchangeable:

- `PreInvocation` carries `conversationId`, `hookEventName`, `modelName`, `isBattleMode`, `invocationNum`, and
  `artifactDirectoryPath`. The adapter handles it only when `invocationNum === 0`; for `invocationNum > 0` it emits
  `{}` **without reading or mutating dedupe state**, so a mid-turn tool round costs no filesystem access and cannot
  perturb the record. When `invocationNum === 0` it applies the full pipeline (dedupe, render, inject).
- `SessionStart` carries `conversationId`, `hookEventName`, `modelName`, and `artifactDirectoryPath` — no `source` and
  no `invocationNum`. A session start is always a fresh session, so it injects regardless of any surviving record.

Antigravity serializes hook payloads as **protojson**, which omits default scalar values. The boundary schema therefore
MUST treat `invocationNum` (proto default `0`) and `isBattleMode` (proto default `false`) as optional: a missing
`invocationNum` means `0` and is handled as the first invocation of a turn, and a missing `isBattleMode` means `false`
and never produces the battle-mode `unavailable` reason. A schema that requires either key would reject every ordinary
payload from a real harness while every hand-written fixture still passed.

## Risks / Trade-offs

- **Committed bundles can drift from source.** Mitigated by `pnpm run check:bundles` (rebuild and diff) in CI and in
  the validation list; the failure is explicit, not silent.
- **Fail-open hides breakage.** A hook that always exits `0` can mask a regression until the model writes model-free
  disclosure. Mitigated by the disclosure evaluation, which grades actual output per harness, and by stderr diagnostics
  in the Codex and Antigravity hook transcripts.
- **Codex requires hook trust.** Codex prompts for plugin-hook approval (`PluginHookTrust`) before running a plugin
  hook; a user who dismisses the prompt gets no injection and falls back to model-free text. Documented in the install
  guide, not worked around.
- **Antigravity `PreInvocation` is gated on `invocationNum === 0`, which is a per-turn gate.** Because the counter
  restarts at `0` for every user turn, a mid-conversation model switch *is* re-injected at the next turn: the new
  turn's first invocation carries the new `modelName`, the signature differs from the record, and the adapter
  injects. Only follow-up tool rounds inside one turn (`invocationNum > 0`) are skipped, and skipping them without
  reading or writing state is exactly what prevents repeated mid-turn injections into persisted history. The residual
  limitation is narrow: a model switch between two tool rounds of the *same* turn is not re-injected until the next
  user turn.
- **Dedupe state adds a filesystem dependency.** A read-only plugin data directory or missing temp directory must not
  break injection; the adapter treats the store as an optimization, logs one static diagnostic, and injects anyway
  (decision 13, category b).
- **No hosted endpoint means no adoption telemetry.** The evaluation reports are the only quality signal; they are
  manual and cost model calls.
- **Large single change.** A first-principles replacement touches all eleven existing capability specs. Grouping into
  one change keeps the retirement, the new layout, and the new policy reviewable together; splitting it would leave
  the repository in states where two context channels or two toolchains coexist.
- **Public surface removal is breaking.** Any existing hosted-MCP user must reinstall through a hook-based distribution
  path; the README documents the migration instead of keeping a shim.
