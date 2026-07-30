## Context

`get_current_coding_agent_model` is available through the local and hosted `ai-disclosure` MCP server. Its current
description says what the tool returns, but it does not describe the user intents that should select it or discourage
the model from answering from self-identification. The disclosure skill explicitly calls the tool when it needs to
name a model, while a general question about the current model or reasoning level does not necessarily activate that
skill.

The existing Codex smoke runner verifies the real CLI-to-MCP path, request metadata propagation, response states, and
isolation. Its prompt names the tool and requires an exact number of calls, so it cannot provide evidence about
autonomous tool selection. Selection also depends on the configured model and can be non-deterministic; it needs an
explicit evaluation workflow rather than a deterministic test disguised as one.

The repository targets Deno and Cloudflare Workers for production, keeps runtime packages independent from tooling,
requires Zod validation at external boundaries, and uses package-owned `Result` failures for expected operational
conditions. A model-evaluation framework would add a new control-flow owner and therefore requires explicit approval;
this change does not need one because the repository already has a Codex CLI smoke adapter and JSON event parser.

## Goals / Non-Goals

**Goals:**

- Increase recall for direct and indirect questions about the active Codex model or reasoning level without widening
  the tool to general model-information requests.
- Preserve the public MCP tool name, empty input, response schema, metadata trust rules, and hosted/local behavior.
- Make the tool's read-only and closed-world safety properties explicit.
- Add a repeatable, model-driven evaluation that measures autonomous target-tool selection across an explicit model
  matrix and a labelled positive and negative prompt corpus.
- Keep corpus validation, event parsing, classification, and scoring deterministic and well covered while keeping
  live inference outside normal test and coverage tasks.
- Produce evidence that can distinguish metadata-selection regressions from Codex process, transport, or response
  failures.

**Non-Goals:**

- Guarantee identical tool-selection behavior for every future model or sampling outcome.
- Broaden the `ai-disclosure` skill into a general model-information skill.
- Add server-level instructions in the first metadata revision.
- Grade the wording or factual quality of the model's final natural-language response.
- Replace the hosted protocol smoke tests or model-context parsing tests.
- Add an evaluation framework, external evaluation service, model router, or persistent result store.
- Run paid or credentialed model evaluations as part of `deno task test` or coverage verification.

## Decisions

### Put selection guidance in the tool description

The tool description is the narrowest surface visible whenever the tool is available. The implementation will use
intent-oriented wording equivalent to:

> Use this tool whenever the user asks which Codex model or model version is active, what model you are using, or
> which reasoning effort or reasoning level is active for the current turn. Also use it before producing text that
> must name the active model. Use its result instead of self-identification, defaults, configuration, or prior
> context. It returns only explicitly supplied current-request metadata and may report that the context is
> unavailable.

The final wording remains a single named definition used by registration and metadata contract tests. The public
protocol name remains `get_current_coding_agent_model`; renaming it would create compatibility cost without solving
the missing intent guidance. The existing title also remains stable for the first evaluation cycle so the primary
selection variable is the description.

The tool will explicitly advertise `readOnlyHint: true`, `destructiveHint: false`, and `openWorldHint: false`.
Annotations describe actual safety properties and avoid approval ambiguity, but they do not replace the intent
description.

Alternatives considered:

- Expanding the disclosure skill description would make unrelated current-model questions load a larger workflow and
  would not help clients that expose the MCP server without the skill.
- Adding MCP server instructions would repeat a single-tool rule at a broader scope and make attribution harder. It
  remains a later option if the description-only candidate does not meet the evaluation corpus.
- Renaming the tool to include reasoning effort would improve lexical overlap but would break the published plugin
  contract or require a long-lived alias.

### Add a dedicated Deno evaluation tooling package

The evaluation will live under a tooling-only `src/evaluation/` package with a public command entry module and
package-private modules for the corpus, Codex argument construction, JSON event parsing, classification, and metric
aggregation. Production model-context, MCP, hosted, and process packages will not import it. The repository will add
an explicit `deno task eval:model-context-tool-selection` command and include the new entry module in type checking,
but not in the normal test command as a live runner.

This follows the existing `src/smoke/` adapter pattern while keeping a different semantic boundary: smoke proves the
protocol path works when a call is required; evaluation measures whether the model chooses that path from user intent.
The runner will reuse the Codex CLI rather than add an evaluation framework or SDK dependency.

Alternatives considered:

- Extending `smoke:codex` with unforced prompts would mix deterministic transport assertions with model-dependent
  behavior and make failures ambiguous.
- Calling an external evaluation API would introduce authentication, data handling, and framework decisions that are
  unnecessary for observing Codex MCP events.
- Treating final prose as the judge would conflate selection with answer quality and require another model or brittle
  text matching.

### Keep the corpus typed, labelled, and implementation-blind

Corpus cases will be repository-owned typed data. Native string enums will represent closed categories and the
`call` versus `do_not_call` expectation; each case will also carry a stable identifier, prompt, and short rationale.
The corpus will contain direct, indirect, paraphrased, multilingual, boundary, and negative requests. Positive
prompts will be rejected by deterministic validation if they mention the server name, tool name, or an explicit
instruction to call a tool.

The initial corpus will be deliberately small enough to review and run across multiple models. New cases must first
be classified by the intended user goal; adding paraphrases solely to improve a reported number would hide rather
than fix a boundary problem. A corpus revision identifier will be emitted in every report so results from different
case sets are not compared as if they were equivalent.

### Isolate every live trial from developer state

The runner will accept an explicit target MCP URL, optional bearer-token environment variable, a validated model and
reasoning-effort matrix, a positive bounded trial count, the Codex executable, and a per-trial timeout. Configuration
entering as environment text or JSON will be parsed immediately with concrete Zod schemas.

Each case/model/trial tuple will launch a fresh `codex exec --ephemeral --json` process with:

- the configured model and reasoning effort;
- ignored user configuration and repository rules;
- a read-only sandbox and no approval prompts;
- one directly configured evaluation MCP server with the target tool pre-approved; and
- the existing isolated `temp/codex` home used only for Codex authentication.

The corpus prompt will be the only user task text. The runner will not append a tool name, expected behavior, output
schema, or explanation that could cue selection. Trials will run sequentially initially to keep rate-limit and
cross-trial interference predictable. Bounded concurrency can be added later only with evidence that evaluation
latency is a material problem.

Before spending model calls, the runner will perform an MCP discovery preflight. It will verify that the target tool
exists and capture the advertised title, description, input schema, and annotations in the report. This proves which
metadata a baseline or candidate run evaluated and catches stale deployments before they create misleading results.

### Parse events once and model trial states explicitly

Codex stdout is an external JSONL boundary. Each non-empty line will be decoded and immediately parsed with concrete
Zod schemas for the terminal turn and completed MCP tool events. Unrelated event variants may be ignored only after
their outer event shape has been safely classified. A completed target call must contain a structured result accepted
by the authoritative `ModelContextSchema`.

The evaluation domain will distinguish a completed observation from an operational failure. Completed observations
record the target call count and valid result count. Expected subprocess exits, timeouts, missing terminal events,
recognized MCP call failures, and invalid structured results will use a package-owned failure union and the
repository's `Result` conventions. Unknown exceptions and promise rejections will remain exceptional.

Raw authorization values, complete environment data, and unbounded stderr will not enter reports. Reports may contain
the configured model identifier, reasoning effort, static corpus case ID, endpoint origin, bounded failure category,
durations, and tool metadata because those values are necessary to reproduce the evaluation.

### Score selection separately from strict trial success

For selection metrics, one or more target calls means the target was selected. The scorer will calculate true
positives, false negatives, false positives, true negatives, recall, precision, and call-count distributions both in
aggregate and per configured model context. Operational failures are excluded from those denominators and reported
separately so an unavailable endpoint cannot masquerade as low model recall.

Strict trial success is narrower:

- a `call` case passes only with exactly one completed target call and one valid structured result;
- a `do_not_call` case passes only with zero target calls; and
- any operational failure fails the run while preserving all completed observations in the report.

The command emits one versioned JSON report to stdout and exits unsuccessfully when any configured trial fails. The
evaluation remains explicitly model-dependent and is not a deterministic CI gate. Deterministic unit tests will
cover corpus invariants, argument construction, event parsing, trial classification, metric calculations, zero
denominators, duplicate calls, and every failure variant.

### Establish baseline before changing production metadata

Implementation order matters. The evaluation harness and deterministic tests will be completed first, then the
current production metadata will be evaluated with a fixed corpus revision, model matrix, reasoning effort, and trial
count. After that report is retained as implementation evidence, only the tool description and annotations will
change before the candidate evaluation is run with the identical inputs.

The metadata snapshot and corpus revision in each report prevent accidental comparison across a stale endpoint or a
changed prompt set. If the candidate still misses cases, the description may be revised one field at a time and the
same evaluation repeated. Server instructions or title changes require a separate explicit design decision rather
than being silently bundled into the first candidate.

### Isolate direct description exposure from deferred discovery

The initial evidence showed no candidate recall improvement, but Codex 0.145 marks ordinary MCP tools as deferred
for every evaluated model because each model advertises tool-search support. MCP discovery proves that Codex fetched
the descriptor; it does not prove that the target description appeared in the first model request. The stable
`codex exec --json` projection also omits internal tool-search calls, so the repository cannot reliably infer that
first discovery transition from its current event stream.

The follow-up evaluation therefore controls the exposure boundary instead of parsing undocumented diagnostics. It
adds a closed `deferred` versus `direct` evaluation setting. `deferred` preserves the original Codex behavior.
`direct` configures both supported spellings of the isolated evaluation namespace as direct-only, which makes the
target declaration model-visible without changing the corpus prompt, tool name, schema, approval policy, endpoint,
model matrix, or reasoning effort. The report records the exposure mode and uses a new report version so direct and
deferred evidence cannot be confused.

This experiment answers whether the description affects selection once it is present on the model-visible surface;
it does not claim that direct exposure represents Codex's default product behavior. A later experiment may add MCP
server instructions to influence deferred discovery, but that is a different treatment and is not bundled here.

The original report and the three original JSON artifacts remain immutable evidence. Follow-up baseline and
candidate runs must write to new paths under a separately named evidence directory. The evaluator continues to emit
JSON on stdout and does not own artifact persistence, so the run procedure must create a previously absent directory
before redirecting either output.

## Risks / Trade-offs

- [Model output is non-deterministic] -> Keep live evaluation outside deterministic tests, support repeated trials,
  report individual observations, and compare only runs with the same matrix and corpus revision.
- [Strict all-trial success can be noisy] -> Preserve confusion-matrix metrics and trial detail so reviewers can
  distinguish an isolated miss from systematic failure; do not weaken the labels after observing results.
- [Evaluation cost grows multiplicatively] -> Keep the initial corpus focused, default to sequential execution, make
  the matrix and trial count explicit, and perform metadata preflight before inference.
- [Positive wording can over-trigger adjacent requests] -> Include boundary and negative prompts and fail strict
  trials on false-positive calls rather than optimizing recall alone.
- [A stale hosted deployment invalidates candidate evidence] -> Snapshot discovered tool metadata and require it to
  match the intended candidate before accepting a report.
- [Codex CLI JSON events can evolve] -> Parse narrow documented shapes with Zod, treat invalid target events as
  operational failures, and cover representative unknown events without propagating broad data.
- [The existing isolated authentication home is shared across sequential trials] -> Use fresh ephemeral sessions and
  no mutable plugin configuration; revisit per-trial homes only if evidence shows authentication state leaks into
  selection.
- [Direct-only namespaces rely on Codex model-visible namespace normalization] -> Configure both the legacy
  `mcp__model_context_evaluation` namespace and the non-prefixed `model_context_evaluation` namespace, and cover the
  exact override with deterministic argument tests.
- [Earlier evidence could be overwritten or conflated] -> Keep the original files untouched, emit the exposure mode
  in version 2 reports, and create a new evidence directory that must not already exist.
- [The evaluation package adds Deno-only process code] -> Keep it in an explicit tooling package outside every
  production and Cloudflare dependency graph.

## Migration Plan

1. Add the typed corpus, pure event/classification/scoring helpers, deterministic tests, live runner, task wiring, and
   documentation without changing the production tool metadata.
2. Run and retain a baseline report for the agreed model matrix and verify its metadata snapshot contains the current
   description.
3. Update the tool description and annotations, then update exact MCP discovery contract tests.
4. Deploy or start the candidate endpoint and run the same evaluation inputs; compare per-case, per-model, and
   aggregate observations with the baseline.
5. Run repository formatting, lint, type checking, deterministic tests, and unit/integration coverage verification.
6. Add the exposure-controlled configuration and report field, then run separately recorded direct-exposure baseline
   and candidate evaluations without modifying the original evidence files.

Rollback consists of restoring the previous description and annotations. The evaluator is additive and can remain in
place to measure a rollback or later metadata candidates. No response data, persistent state, or client configuration
requires migration.

## Open Questions

- Which model and reasoning-effort matrix should be recorded as the initial publication baseline? The runner will
  require explicit values rather than hard-code a model catalogue, so this can be chosen at evaluation time without
  changing the capability contract.
- How many repeated trials should release evidence use? One trial is sufficient for a fast local check; repeated
  trials provide stronger evidence at proportionally higher inference cost. The report records the chosen count.
