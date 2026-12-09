## 1. Toolchain Replacement

- [x] 1.1 Add `package.json` (name `ai-disclosure`, `private: true`, `engines.node >= 22.19`, `packageManager` pinned
  to one pnpm version, `type: module`) with scripts `format`, `format:check`, `lint`, `check`, `test`, `test:unit`,
  `test:integration`, `coverage:unit`, `coverage:integration`, `build`, `check:bundles`, `sync:skills`, `deps:audit`,
  and `eval:disclosure`.
- [x] 1.2 Add `tsconfig.json` (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`,
  `module: nodenext`) and `biome.json` covering `src`, `tests`, `scripts`, and `plugins`, with the rules Biome can decide
  from one syntax node enabled (`noExplicitAny`, `noNonNullAssertion`, `noTsIgnore`, import organization) and no
  suppression comments accepted by policy.
- [x] 1.3 Add `vitest.config.ts` with two projects (unit: `src/**/*.test.ts` and `scripts/**/*.test.ts`, integration:
  `tests/**/*.test.ts`), the `@vitest/coverage-v8` provider, and per-project coverage blocks: the unit project writes to
  `coverage/unit/` and
  enforces 90% lines, branches, and functions, the integration project writes to `coverage/integration/` and enforces
  80%, and the live Codex, Antigravity, and Pi CLI runners are listed under the integration project's `coverage.exclude`.
- [x] 1.4 Add `scripts/build.ts` declaring the three bundle targets (`plugins/codex/hooks/hook.mjs`,
  `plugins/antigravity/hook.mjs`, `plugins/pi/extension.mjs`), `format: esm`, `platform: node`, `target: node22`,
  `bundle: true`, no external runtime dependencies, and the default/`--sync-skills`/`--check` modes.
- [x] 1.5 Add `tsx` as a devDependency and make it the only way repository TypeScript runs: `lint`, `build`,
  `sync:skills`, `check:bundles`, and `eval:disclosure` invoke `tsx` on `scripts/check/architecture.ts`,
  `scripts/build.ts`, and `src/eval/run.ts`. Record in `CONTRIBUTING.md` why Node type stripping is not an option:
  native string enums are non-erasable syntax, so the loader is a pinned devDependency only.
- [x] 1.6 Delete `deno.jsonc`, `deno.lock`, `main.ts`, `serverless.ts`, `wrangler.jsonc`, `Dockerfile`,
  `.dockerignore`, `deploy/`, `.wrangler/`, and every `src/` package that only served MCP, hosting, process startup,
  deployment, smoke testing, or the Deno lint plugin.
- [x] 1.7 Delete the legacy distribution remnants: `plugins/.mcp.json`, `plugins/.codex-plugin/`, `plugins/skills/`,
  and the empty root `.codex-plugin/` directory.
- [x] 1.8 Replace `.gitignore` with Node entries that ignore `node_modules/`, `coverage/`, `temp/`, `tmp/`, and build
  scratch space while keeping committed bundles tracked.
- [x] 1.9 Replace `.github/workflows/deploy-hosted.yml` with a validation workflow on Node >= 22.19 that runs
  `pnpm install --frozen-lockfile`, then `format:check`, `lint`, `check`, `test`, `coverage:unit`,
  `coverage:integration`, and `check:bundles` without any preceding `build`, so a stale committed bundle fails CI.
  The workflow MUST NOT run the mutating `sync:skills` command; skill byte-equality is verified by the non-mutating
  checks and tests instead.
- [x] 1.10 Update `AGENTS.md`/`CONTRIBUTING.md` so the validation workflow, coverage profile locations, the Biome versus
  architecture-gate split, the `tsx` tooling rule, and the tool names match pnpm, Biome, Vitest, esbuild, and the gate.
- [x] 1.11 Enforce the Node.js baseline with `.npmrc` `engine-strict=true` and the CI `node-version` pin, and make
  `deps:audit` a thin `pnpm outdated` wrapper. Ship no hand-rolled engine, major, or audit scripts; review rejects a
  duplicate major during a refresh.

## 2. Result Contract and Model-Context Core

- [x] 2.1 Add failing unit tests for `ErrorContext` and the constrained `Result`/`ResultAsync` aliases: origin trace
  identity, ordered context labels, no mutation, and no structured-field copying.
- [x] 2.2 Port `src/result/` to Node as one lean module (`src/result/result.ts`) with `neverthrow` results,
  `createErrorContext`, `ErrorContext`, and the constrained aliases. No barrel and no unused append helper.
- [x] 2.3 Add failing unit tests for `src/core/model_context.ts`: `known` when model and reasoning level are present,
  `unknown_reasoning` when only a model is present (asserting the enum member `ModelContextState.UnknownReasoning` and
  its wire value `unknown_reasoning`), `unavailable` for a missing model, for the literal `auto`, and for battle mode;
  every invalid field combination unrepresentable by the plain types.
- [x] 2.4 Implement `ModelContextState` as a native string enum with `known`, `unknown_reasoning`, and `unavailable`,
  three plain state-specific types, and the `ModelContext` discriminated union. `normalizeModelContext` is the only
  constructor; the core carries no dead serialized-context parser or schema.
- [x] 2.5 Add failing unit tests for `src/core/injection.ts`: fixed tag, fixed field order, deterministic output for the
  same input, `unknown_reasoning` renders the model without a reasoning level, `unavailable` renders the reason and the
  no-guess instruction, and rendered text contains no harness name.
- [x] 2.6 Implement the injection renderer as a pure function with module-local format constants.
- [x] 2.7 Add failing unit tests for `src/core/dedupe.ts` that run entirely in memory: inject on first record, skip on
  identical signature, inject on model or reasoning change, inject on a fresh-session flag, reject empty, path-like,
  traversal, over-long, and out-of-charset session identifiers, round-trip the record schema, and drive every decision
  through an in-memory `DedupeStore` double with no filesystem access.
- [x] 2.8 Implement `src/core/dedupe.ts` as a pure, I/O-free module: `parseSessionId`, `computeSignature`,
  `shouldInject`, `DedupeRecordSchema` with `encodeRecord`/`parseRecord`, and the `DedupeStore` port interface. It MUST
  import no `node:` built-in and MUST NOT resolve, read, or write a state path.
- [x] 2.9 Delete the `src/core/mod.ts` barrel. Adapters and the evaluation import `model_context.ts`, `injection.ts`,
  and `dedupe.ts` directly, so the architecture gate no longer needs a public-entry rule.

## 3. Codex Adapter

- [x] 3.1 Add failing unit tests for the Codex stdin boundary: `SessionStart` and `UserPromptSubmit` payloads parse,
  `reasoningLevel` is `null` → `unknown_reasoning`, an `auto` model is `unavailable`, and unknown fields are discarded.
- [x] 3.2 Implement `src/adapters/codex/_input.ts` with a `Schema`-suffixed `zod/mini` schema for the two event
  payloads and a projection into `ModelContext` plus a validated session id.
- [x] 3.3 Add failing unit tests for the Codex output envelope: injection produces
  `{ hookSpecificOutput: { hookEventName, additionalContext } }`, a deduplicated turn produces `{}`, and the
  `hookEventName` echoes the input event.
- [x] 3.4 Implement `src/adapters/codex/hook.ts` as the package entry, wiring stdin → parse → dedupe → render →
  envelope, with input/payload failures projected to `{}` and state/dedupe failures projected to a diagnostic plus the
  rendered block, and with an outer boundary that writes `{}` to stdout, prints the original `Error` on stderr, and
  exits `0`.
- [x] 3.5 Implement `src/adapters/_state_store.ts` as the single internal `DedupeStore` implementation: directory
  resolution (`PLUGIN_DATA` → OS temp `ai-disclosure/state-<uid>` for Codex), and atomic persistence (write a sibling
  temp file, `fsync`, `rename`), expressing every failure as the adapter's typed `StateFailure`.
- [x] 3.6 Add failing integration tests under `tests/adapters/_state_store.test.ts` for the filesystem behavior: atomic
  replacement leaves no partial file, a corrupt record reads as no record, a read-only or missing directory surfaces a
  typed failure instead of throwing, and Codex directory precedence prefers `PLUGIN_DATA` over the temp fallback.
- [x] 3.7 Add a failing integration test that spawns the built `plugins/codex/hooks/hook.mjs` with a temp `PLUGIN_DATA`
  and asserts the first injection, the second-turn silence, and re-injection after a model change, plus `{}` on
  malformed stdin and on an unknown event name.

## 4. Antigravity Adapter

- [x] 4.1 Add failing unit tests for the Antigravity stdin boundary: `SessionStart` and `PreInvocation` payloads parse,
  `modelName` survives verbatim including any effort suffix, `isBattleMode: true` is `unavailable`, `auto` is
  `unavailable`, omitted `invocationNum` parses as `0`, omitted `isBattleMode` parses as `false`, `SessionStart`
  accepts a payload with neither `source` nor `invocationNum`, and every unrelated field is discarded.
- [x] 4.2 Implement `src/adapters/antigravity/_input.ts` with the `zod/mini` payload schema, `invocationNum` and
  `isBattleMode` optional because protojson omits default scalars, the verbatim model projection, and the availability
  rules.
- [x] 4.3 Add failing unit tests proving the per-turn gate: `invocationNum > 0` emits `{}` and performs no store read or
  write against a spying double, `invocationNum === 0` runs the full pipeline, and a new turn whose model differs from
  the recorded signature injects again.
- [x] 4.4 Add failing unit tests proving `SessionStart` always injects regardless of a matching record.
- [x] 4.5 Add failing unit tests for the Antigravity envelope: `{ injectSteps: [{ systemMessage: { systemMessage } }] }`
  on injection and `{}` when deduplicated.
- [x] 4.6 Implement `src/adapters/antigravity/hook.ts` with the same pipeline as Codex, accepting state under
  `PLUGIN_DATA`, then `artifactDirectoryPath/scratch/`, then the OS temp fallback.
- [x] 4.7 Extend `tests/adapters/_state_store.test.ts` with the Antigravity precedence: `PLUGIN_DATA` wins over
  `artifactDirectoryPath/scratch/`, which wins over the OS temp directory.
- [x] 4.8 Add a failing integration test that runs the built `plugins/antigravity/hook.mjs` in an isolated artifact
  directory and asserts injection, followed by `{}` for `invocationNum > 0`, silence for a repeated signature on the
  next turn, and re-injection after a battle-mode→single-model transition.

## 5. Pi Extension

- [x] 5.1 Add failing unit tests for the Pi context projection: `known` when `ctx.model.id` and the thinking level are
  present, `unknown_reasoning` when the thinking level is absent, `unavailable` when no model is active, and the model
  id used verbatim with no provider prefix.
- [x] 5.2 Implement `src/adapters/pi/_projection.ts` reading `ctx.model?.id` and
  `ctx.thinkingLevel ?? pi.getThinkingLevel()` and producing `ModelContext`, with the protocol interfaces defined in
  the same module.
- [x] 5.3 Add failing unit tests for section mutation: the handler assigns
  `event.systemPromptOptions.sections["ai_disclosure"]`, a second run replaces the same section, no other section is
  touched, and no store or state file is constructed.
- [x] 5.4 Implement `src/adapters/pi/extension.ts` as an `ExtensionFactory` registering `before_agent_start`.
- [x] 5.5 Add a failing integration test that loads the built `plugins/pi/extension.mjs` into a Pi-shaped harness double
  and asserts an updated section after a mid-session model switch, plus a guard that `ctx.getThinkingLevel` is never
  referenced.

## 6. Disclosure Policy

- [x] 6.1 Rewrite `skills/ai-disclosure/SKILL.md` with harness-neutral wording: no harness name anywhere, fixed
  disclosure forms for PR drafted, PR lightly assisted, issue drafted, issue analyzed, and the `Assisted-by:` trailer,
  model-free fallbacks, and placeholder replacement.
- [x] 6.2 Teach the policy to read only the injected `<ai_disclosure_model_context>` block, to use `model:` verbatim, to
  replace stale or placeholder models, to fall back only when the block is absent or reports `model: unavailable`, to
  never substitute the session model even when asked for it, and to include a reasoning level only when the user
  explicitly asks. Keep the hand-edited policy near seventy lines.
- [x] 6.3 Add failing unit tests over the policy text: no harness token, every fixed form present exactly, fallbacks
  present, the model-free trailer reads `Assisted-by: AI`, placeholder never emitted, and reasoning-level mention gated
  on explicit request.

## 7. Multi-Harness Distribution

- [x] 7.1 Add `plugins/codex/.codex-plugin/plugin.json` declaring `skills: "./skills/"` and `hooks: "./hooks/hooks.json"`
  with no `mcpServers` key, and `plugins/codex/hooks/hooks.json` registering `SessionStart` and `UserPromptSubmit`.
- [x] 7.2 Add `plugins/antigravity/plugin.json` declaring `"name": "ai-disclosure"` and `plugins/antigravity/hooks.json`
  at the plugin root, registering `SessionStart` and `PreInvocation`, and validate with
  `agy plugin validate plugins/antigravity --strict`.
- [x] 7.3 Add `plugins/pi/extension.mjs` to the build targets and declare the Pi package in the root `package.json`
  (`"pi": { "extensions": ["./plugins/pi/extension.mjs"], "skills": ["./skills"] }`).
- [x] 7.4 Implement `pnpm run sync:skills` (the build module with `--sync-skills`) to copy the canonical policy into the
  Codex and Antigravity plugin roots, and add a failing test that compares the copies byte for byte.
- [x] 7.5 Implement `pnpm run check:bundles` (the build module with `--check`) to rebuild into `temp/bundles/` and diff
  against the committed bundles, and add a failing test proving a drifted bundle is reported.
- [x] 7.6 Update `.agents/plugins/marketplace.json` so the local source points at `./plugins/codex` and the entry
  declares no `authentication` policy, then delete the stale `"authentication": "ON_INSTALL"` field from the current
  file.
- [x] 7.7 Add manifest tests: Codex plugin has no `mcpServers`, Antigravity keeps `hooks.json` at the root and sets
  `"name": "ai-disclosure"`, both plugin roots contain a `skills/ai-disclosure/SKILL.md`, and every declared path
  exists.
- [x] 7.8 Add an install-command test or assertion set that pins the verified commands: `codex plugin marketplace add
  <repository-or-plugins/codex-path>` then `codex plugin add ai-disclosure@quantumlab`, and `agy plugin install
  <path to plugins/antigravity>` or `agy plugin install ai-disclosure@<marketplace>`, with no `.zip` or URL install
  claim, because `agy 1.5.26` accepts those targets only for `agy plugin validate`.

## 8. Disclosure Evaluation

- [x] 8.1 Add failing unit tests for the corpus: stable identifiers, closed category enum, expectation per case, and
  coverage of PR drafted, PR light assist, issue drafted, issue analysis, commit trailer, stale-model replacement,
  unavailable/fallback, and negative cases.
- [x] 8.2 Implement `src/eval/_corpus.ts` with the typed, revisioned corpus. Every fallback case is derived from its
  positive pair, so prompt parity and the model-free expectation hold by construction; the redundant runtime validator
  is deleted. The module stays `_`-prefixed because it is package-private.
- [x] 8.3 Add failing unit tests for the grader: exact expected line, missing disclosure on a positive case,
  unsolicited disclosure on a negative case, a fallback disclosure line containing ` using <model>`, a placeholder, or a
  non-`AI` `Assisted-by:` value, a fallback case that passes with the exact model-free form, a fallback case whose
  technical prose mentions a model and still passes, and a stale model left in place.
- [x] 8.4 Implement `src/eval/_grader.ts` as a pure function returning a per-case verdict with a closed outcome enum,
  scoping every disclosure rule to lines that start with the fixed prefixes, requiring exactly one disclosure line,
  checking the fallback stale model, and removing the reported model before the harness-name rule.
- [x] 8.5 Add failing unit tests for the three runners' argument and environment construction: the isolated roots, the
  credential-staging step that never reads contents, proxy passthrough, the exact `codex`, `agy`, and `pi` argument
  vectors, the paired fallback variant per harness, and reports written to `temp/`. The pure half lives in
  `src/eval/_runners/_args.ts` (argument vectors, config filtering, hook-trust and transcript parsers through one
  `parseJsonLine(text, schema)` helper), `src/eval/_proxy.ts`, and `src/eval/_cli.ts` (Node's `parseArgs`) so it is
  unit-tested; the I/O half lives in `src/eval/_runners/_workspace.ts` and is integration-tested, and the shared trial
  execution lives in `src/eval/_runners/_execution.ts`.
- [x] 8.6 Implement `src/eval/_runners/{codex,antigravity,pi}.ts` with the concrete mechanics: a temp `CODEX_HOME`
  staging `~/.codex/auth.json` (falling back to `temp/codex/auth.json`, or `OPENAI_API_KEY`) by symlink or copy, `codex
  plugin marketplace add` plus `codex plugin add ai-disclosure@quantumlab`, a `hooks/list` query whose
  `[hooks.state.<key>]` table is written into the isolated `config.toml`, then `codex exec --json`; a temp workspace
  with `.agents/plugins/ai-disclosure/` plus a temp `HOME` staging `~/.gemini` and `scutil --proxy` proxy exports, then
  `agy --output-format json --model <id> --print=<prompt>`; and `pi --agent-dir <tempDir> --no-extensions --no-skills -e
  ./plugins/pi/extension.mjs --skill ./skills/ai-disclosure/SKILL.md --no-session -p --mode json`. Each runner also
  implements its fallback variant (hook trust removed for Codex, `hooks.json` absent for Antigravity, and `--skill`
  without `-e` for Pi) and deletes its isolated root afterwards. The live credential is staged first because a stale
  repository copy carries a rotated refresh token, and it is symlinked so a refresh lands in the developer's own file.
- [x] 8.7 Implement `src/eval/run.ts` producing versioned, sanitized JSON reports and a non-zero exit status when any
  case fails or any trial is operationally incomplete.
- [x] 8.8 Wire `pnpm run eval:disclosure -- --harness <codex|antigravity|pi|all>`, `pnpm run eval:codex`,
  `pnpm run eval:antigravity`, and `pnpm run eval:pi`, and document that live evaluation stays out of `pnpm test` and
  out of the coverage thresholds.

## 9. Retirements

- [x] 9.1 Delete every hosted, MCP, process, deployment, and smoke module together with their tests and tasks.
- [x] 9.2 Remove the hosted endpoint references from `README.md`, `ARCHITECTURE.md`, and the marketplace description,
  replacing them with per-harness install instructions.
- [x] 9.3 After archiving, rewrite the `## Purpose` section of the four retired specs so it states the retirement and
  names the replacement capability.

## 10. Documentation

- [x] 10.1 Rewrite `README.md` around the three install paths (`codex plugin marketplace add` + `codex plugin add
  ai-disclosure@quantumlab`, `agy plugin install <plugin directory>` or `ai-disclosure@<marketplace>`, and
  `pi install git:github.com/QuantumGhost/ai-disclosure`), the Codex hook-trust prompt, and the model-free behavior.
- [x] 10.2 Rewrite `ARCHITECTURE.md` to describe `src/result`, `src/core`, `src/adapters`, `src/eval`, the per-harness
  entry modules, the bundle graph, the dependency direction, the pure-core/imperative-adapter split, and the retired
  components.
- [x] 10.3 Document the evaluation workflow, corpus revisioning, report fields, per-harness isolation mechanics, and
  cost expectations in `README.md` and `ARCHITECTURE.md`, including the verified live results per harness.

## 11. Architecture Gate

- [x] 11.1 Add failing unit tests beside `scripts/check/architecture.ts` that evaluate in-memory fixtures for every rule
  Biome cannot express: `_`-prefixed cross-package imports and re-exports (value, `import type`, named, `export *`,
  literal dynamic import), `unknown` without an immediate schema parse, the lowercase `object` type, `as Type` and
  angle-bracket assertions with `as const` permitted, unvalidated `JSON.parse()` results, `z.unknown()`, `biome-ignore`
  and `@ts-expect-error` suppression comments, package dependency direction, and `node:`/environment imports inside
  `src/core/` and `src/result/`.
- [x] 11.2 Implement `scripts/check/architecture.ts` with the TypeScript compiler API over a fixture import graph,
  reporting one diagnostic per violation with a file and line, exiting non-zero on any violation, and performing no I/O
  beyond reading already-checked-in sources.
- [x] 11.3 Wire the gate into `pnpm run lint` after Biome and before the type check, executing it through `tsx`, and
  document the exhaustive Biome-versus-gate split so no prohibited construct is owned by both or by neither.
- [x] 11.4 Confirm the split against `CONTRIBUTING.md`: explicit `any`, non-null assertions, and `@ts-ignore` are Biome
  rules, while `object`, `as Type`, angle brackets, `@ts-expect-error`, `biome-ignore`, `unknown` usage, `z.unknown()`,
  `JSON.parse()` validation, module privacy, dependency direction, and core I/O purity are gate rules.

## 12. Validation

- [x] 12.1 Run `pnpm run format`, `pnpm run lint`, and `pnpm run check` and fix every diagnostic without suppressions.
- [x] 12.2 Run `pnpm test`, then `pnpm run coverage:unit` and `pnpm run coverage:integration` and confirm the 90% / 80%
  thresholds for lines, branches, and functions.
- [x] 12.3 Run `pnpm run build` followed by `pnpm run check:bundles` and confirm the committed bundles are current.
- [x] 12.4 Run `pnpm run sync:skills` and confirm the plugin copies are byte-identical to the canonical policy.
- [x] 12.5 Run `pnpm run deps:audit` and confirm the audit report; confirm `.npmrc` `engine-strict=true` and the CI
  `node-version` pin enforce the Node.js baseline without a hand-rolled check.
- [x] 12.6 Run `agy plugin validate plugins/antigravity --strict`, install both plugins into isolated temporary roots,
  and confirm injection, dedupe, per-turn gating, session start, and fallback behavior without touching the developer's
  real configuration.
- [ ] 12.7 Run the disclosure evaluation for Antigravity and Pi post-ablation (14/14 each) and for Codex. The Codex
  post-ablation rerun is blocked by the account's exhausted API credit balance (`credit_balance_exhausted`); 13 of 14
  trials were operational quota failures, recorded under ignored `temp/eval-ablation-2026-12-09/codex.json`. Re-run
  `pnpm run eval:codex -- --model gpt-6.2-sol --out temp/eval-ablation-2026-12-09/codex.json` once the account has
  credit; the pre-ablation Codex run was 14/14.
- [x] 12.8 Run `openspec validate hooks-multi-harness-rewrite --strict` and `openspec validate --specs` and confirm no
  errors.

## 13. Review Ablation

- [x] 13.1 Delete `src/eval/_paths.ts` and its unit test; resolve the repository root from `import.meta.url` inside
  `src/eval/run.ts` and `src/eval/_runners/_workspace.ts`, so no unit test performs filesystem I/O.
- [x] 13.2 Harden the grader: derive reasons through a `Set`, require exactly one disclosure line, remove the reported
  model before the harness-name check (so `gpt-5.1-codex` is not a harness mention), scope the rule to disclosure lines,
  reject a surviving stale model in the fallback stale-replacement case, and delete the unused case lookup.
- [x] 13.3 Guard the Antigravity `~/.gemini/config` staging with an existence probe and wrap isolated setup in a
  typed `SetupFailed` boundary instead of letting `ENOENT` escape.
- [x] 13.4 Fail the Codex hook-trust query on an early child close, clear both timers inside `finish`, and reuse
  `CODEX_PLUGIN_DATA_DIRECTORY` instead of a duplicated literal.
- [x] 13.5 Delete the dead model-context schema/parser/failure types, define the three context variants as plain types
  constructed only by `normalizeModelContext`, and delete the `src/core/mod.ts` and `src/result/mod.ts` barrels.
- [x] 13.6 Import core modules directly from adapters, remove the architecture gate's public-entry rule, and allow the
  typed `parseJson*(text, schema)` helper while raw unvalidated `JSON.parse()` stays banned.
- [x] 13.7 Switch hook boundaries and the dedupe record to `zod/mini`, collapsing the bundles to about 72 KB / 78 KB for
  the hooks and under 4 KB for the Pi extension, which carries no `zod` and no `neverthrow`.
- [x] 13.8 Collapse the build/sync/check cluster into one `scripts/build.ts` with default, `--sync-skills`, and
  `--check` modes, delete `esbuild.config.ts` and the legacy engine, major, and audit scripts, and add
  `.npmrc` `engine-strict=true` plus a `pnpm outdated` audit script.
- [x] 13.9 Derive the fallback corpus from the positive cases, delete its redundant runtime validator, extract the
  shared trial execution and harness-version detection, delete the unused report parser, and move the CLI to Node's
  `parseArgs`.
- [x] 13.10 Simplify the process wrapper, merge the Pi protocol types into the projection, delete the zero-caller
  payload parsers, and remove `export` from declarations with no external module caller.
- [x] 13.11 Render the minimal three-state block (no `state:` line, no `reasoning_level` placeholder) and compress the
  policy to roughly seventy lines while keeping all ten fixed forms verbatim and forbidding session-model substitution.
- [x] 13.12 Replace brittle policy prose snapshots with contract-level distribution tests and remove the duplicated
  rebuild check and the test-helper meta-test.
