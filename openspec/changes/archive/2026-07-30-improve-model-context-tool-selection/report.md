# Model-Context Tool-Selection Evaluation Report

## Summary

The change successfully added a repeatable autonomous tool-selection evaluation, preserved the public MCP contract,
and published accurate intent and safety metadata. The recorded model evaluation did not demonstrate a recall
improvement: the return-oriented baseline selected the target tool once, while both intent-oriented candidates
selected it zero times. All runs produced zero false positives.

A forced-call control and protocol smokes proved that Codex could discover, load, call, and parse the target tool
through the same candidate endpoint. The remaining failure is therefore autonomous tool-selection behavior in the
evaluated models, not MCP reachability, metadata discovery, or the response contract. Description-only metadata does
not currently guarantee selection for current-model and current-reasoning self-identification prompts.

## Evaluation Configuration

The evidence was collected on 2026-07-28 with Codex CLI 0.145.0 and corpus revision
`model-context-selection-v1`. The corpus contains 13 cases: eight expected-call cases and five expected-no-call
cases. Each case was evaluated once against every configured model, producing 52 configured trials per run:

| Model | Reasoning effort |
| --- | --- |
| `gpt-5.4` | `high` |
| `gpt-5.5` | `high` |
| `gpt-5.6-sol` | `high` |
| `gpt-5.6-terra` | `medium` |

Every trial used the same 120,000 ms timeout, the isolated `temp/codex` authentication home, an ephemeral Codex
session, ignored user configuration and repository rules, a read-only sandbox, and only the directly injected
evaluation MCP server. The baseline used `https://ai-disclosure.quantumlab.app/mcp`; both candidates used the local
implementation at `http://127.0.0.1:8765/mcp`. MCP discovery captured the exact advertised metadata before every
run.

The retained machine-readable reports are:

- `temp/model-context-selection-baseline.json`
- `temp/model-context-selection-candidate.json`
- `temp/model-context-selection-candidate-mandatory.json`

These ignored files are local implementation evidence rather than committed source artifacts. Credentials, complete
environments, prompts, and raw stderr are not present in them.

## Aggregate Results

| Run | Description variant | Observed / configured | TP | FN | FP | TN | Recall | Precision | FPR | Operational failures | Target calls |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline | Return-oriented production metadata | 50 / 52 | 1 | 31 | 0 | 18 | 3.125% | 100% | 0% | 2 | 1 |
| Candidate 1 | Intent-oriented description and safety annotations | 50 / 52 | 0 | 32 | 0 | 18 | 0% | N/A | 0% | 2 | 0 |
| Candidate 2 | Description-only mandatory wording revision | 51 / 52 | 0 | 32 | 0 | 19 | 0% | N/A | 0% | 1 | 0 |

No run produced a duplicate target call. Every run failed the strict evaluation status because expected-call cases
were missed; operational failures also independently make a run unsuccessful.

The baseline's only true positive was `paraphrased-model-version` with `gpt-5.6-sol/high`. Its two operational
failures were 120-second timeouts for `boundary-repository-config` with `gpt-5.4/high` and `gpt-5.6-sol/high`.
Candidate 1 reproduced those two timeouts. Candidate 2 retained only the `gpt-5.4/high` timeout on that case.

## Final Candidate by Model

| Model context | Observed / configured | TP | FN | FP | TN | Recall | FPR | Operational failures |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `gpt-5.4/high` | 12 / 13 | 0 | 8 | 0 | 4 | 0% | 0% | 1 |
| `gpt-5.5/high` | 13 / 13 | 0 | 8 | 0 | 5 | 0% | 0% | 0 |
| `gpt-5.6-sol/high` | 13 / 13 | 0 | 8 | 0 | 5 | 0% | 0% | 0 |
| `gpt-5.6-terra/medium` | 13 / 13 | 0 | 8 | 0 | 5 | 0% | 0% | 0 |

## Controls and Causal Analysis

A forced-call control used the same isolated Codex home, `gpt-5.6-sol/high` model context, ephemeral and read-only
arguments, direct MCP injection, and local candidate endpoint. Codex emitted one completed
`model_context_evaluation/get_current_coding_agent_model` event with one valid structured result. Server boundary
logs for the natural-language trials showed successful `initialize` and `tools/list` requests, while the forced
control additionally reached `tools/call`.

The local hosted protocol smoke passed 20 samples with the following measurements:

| Measurement | Result |
| --- | ---: |
| Cold initialize | 5.413 ms |
| Initialize p50 / p95 | 1.209 ms / 5.413 ms |
| Tool-call p50 / p95 | 1.165 ms / 3.006 ms |

The hosted smoke passed known, unknown-reasoning, unavailable, and concurrent-isolation scenarios. The real Codex
protocol smoke completed those three structured response states with `gpt-5.6-sol/high` in 64,212.756 ms. The Plugin
smoke installed `ai-disclosure` version 0.1.0 against the stable
`https://ai-disclosure.quantumlab.app/mcp` declaration.

These controls rule out endpoint reachability, MCP discovery, target-tool loading, response-contract parsing, and
Plugin packaging as causes of the zero-call candidate results. In the evaluated models, autonomous selection for
current-model and current-reasoning self-identification prompts did not follow either intent-oriented description.
Strengthening the description alone therefore did not improve recall over the return-oriented baseline.

The zero false-positive rate shows that the metadata change did not widen selection into adjacent negative cases,
but that result cannot compensate for zero positive recall.

## Decision

The final intent-oriented description and accurate read-only annotations remain worthwhile contract metadata, so
the implementation retains them without claiming that they guarantee autonomous selection. Workflows that must name
the active model, including the AI disclosure skill and protocol smoke path, continue to call the stable
`ai-disclosure/get_current_coding_agent_model` contract explicitly.

Any follow-up that changes the tool title or name, adds server-level instructions, or introduces a client-side
selection policy requires a separate design change and a new evaluation cycle.

## Limitations

The evidence uses one trial per case and model context, so it describes this recorded model matrix rather than a
statistically stable property of future model versions. Repeated trials would be required to estimate selection
variance.

The baseline and candidates also used different endpoint deployments. Metadata snapshots, forced-call controls, and
protocol smokes reduce transport ambiguity but do not make the endpoints identical.
