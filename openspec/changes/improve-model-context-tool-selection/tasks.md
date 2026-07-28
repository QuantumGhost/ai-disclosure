## 1. Deterministic Evaluation Domain

- [ ] 1.1 Add failing unit tests for corpus case typing, stable identifiers, category coverage, call and do-not-call
  expectations, and rejection of positive prompts that reveal the MCP server, tool name, or required call behavior.
- [ ] 1.2 Implement the typed, revisioned model-context selection corpus under a package-private `src/evaluation/`
  module, including direct, indirect, paraphrased, multilingual, boundary, and negative cases.
- [ ] 1.3 Add failing unit tests for Codex JSONL event parsing, completed target-call validation with
  `ModelContextSchema`, zero calls, duplicate calls, unrelated events, malformed target events, and missing terminal
  events.
- [ ] 1.4 Implement narrow Zod event parsers and explicit completed-observation versus package-owned operational
  failure types without converting unknown exceptions into evaluation outcomes.
- [ ] 1.5 Add failing unit tests for strict trial classification and aggregate plus per-model confusion-matrix metrics,
  including zero denominators, excluded operational failures, and duplicate-call selection accounting.
- [ ] 1.6 Implement pure trial classification, metric aggregation, and versioned report construction that preserves
  partial observations and fails strict runs on any mismatched or operationally failed trial.

## 2. Isolated Live Evaluation Runner

- [ ] 2.1 Add failing unit tests for parsing the target URL, optional bearer credential, explicit model and reasoning
  matrix, bounded trial count, Codex executable, and timeout into concrete evaluation configuration.
- [ ] 2.2 Implement the validated evaluation configuration boundary and sanitized package-owned failures, excluding
  credentials, complete environments, and unbounded stderr from failure values and reports.
- [ ] 2.3 Add failing unit tests for Codex argument and environment construction that prove each trial is ephemeral,
  ignores user configuration and repository rules, uses a read-only sandbox, exposes only the evaluation MCP server,
  pre-approves the target tool, preserves the corpus prompt verbatim, and uses the isolated Codex home.
- [ ] 2.4 Implement MCP discovery preflight with the existing MCP SDK so the runner rejects a missing target tool and
  snapshots its title, description, input schema, and annotations before launching model trials.
- [ ] 2.5 Implement sequential case/model/trial execution through `codex exec --json`, consume every expected result,
  enforce per-trial timeouts and cleanup, emit one machine-readable report, and return an unsuccessful exit status for
  failed strict trials or operational failures.
- [ ] 2.6 Add `eval:model-context-tool-selection` task and type-check wiring with the minimum Deno environment, network,
  process, and isolated-auth read permissions; keep live inference out of standard unit, integration, and coverage
  tasks.
- [ ] 2.7 Update architecture boundary checks and `ARCHITECTURE.md` so `src/evaluation/` is an explicit Deno-only
  tooling package that no production runtime package or Cloudflare bundle may import.
- [ ] 2.8 Document evaluation configuration, authentication setup, report fields, cost scaling, and the distinction
  between protocol smoke tests and autonomous selection evaluation in `README.md`.

## 3. Baseline Evidence

- [ ] 3.1 Complete deterministic evaluation unit tests and run the live evaluator against the unchanged tool metadata
  with an explicitly recorded multi-model matrix, reasoning efforts, corpus revision, and trial count.
- [ ] 3.2 Retain the baseline report as implementation evidence outside committed source, verify its metadata snapshot
  contains the original return-oriented description, and record per-case, per-model, and aggregate misses without
  changing corpus labels after observing results.

## 4. Intent-Oriented MCP Metadata

- [ ] 4.1 Add failing MCP discovery contract assertions for the intent-oriented description and explicit
  `readOnlyHint: true`, `destructiveHint: false`, and `openWorldHint: false` annotations while retaining the current
  title, public tool name, and empty input schema.
- [ ] 4.2 Replace the return-only description with one named definition covering active model, model version,
  self-referential model usage, reasoning effort, reasoning level, and model-naming output, including the prohibition
  against self-identification, defaults, configuration, and prior context.
- [ ] 4.3 Register the explicit safety annotations and verify existing known, unknown-reasoning, unavailable, hosted,
  and local response-contract tests remain unchanged.

## 5. Candidate Evaluation and Documentation

- [ ] 5.1 Start or deploy a candidate endpoint, run discovery preflight, and verify the report snapshots the intended
  description and annotations before spending model calls.
- [ ] 5.2 Run the candidate with the exact baseline corpus revision, model matrix, reasoning efforts, and trial count;
  compare strict outcomes, recall, false positives, duplicate calls, and operational failures at case, model, and
  aggregate levels.
- [ ] 5.3 If the candidate misses labelled cases, revise only the tool description and repeat the identical evaluation
  until the committed candidate satisfies every strict trial or the remaining model-specific limitation is explicitly
  documented; do not relabel or remove a case in response to a failed candidate.
- [ ] 5.4 Confirm the AI disclosure skill still resolves the model through the unchanged tool name and that plugin,
  manual MCP, and local stdio documentation use the preserved public contract.

## 6. Repository Validation

- [ ] 6.1 Run `deno task fmt`, `deno task lint`, and `deno task check` after all evaluation and metadata changes.
- [ ] 6.2 Run `deno task test`, then generate and verify unit and integration coverage with
  `deno task coverage:unit` and `deno task coverage:integration`.
- [ ] 6.3 Run the existing hosted, Codex protocol, and plugin smoke paths applicable to the selected candidate endpoint,
  and confirm their transport and packaging evidence remains distinct from the new selection report.
