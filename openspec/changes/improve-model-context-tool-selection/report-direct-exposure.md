# Direct-Exposure Model-Context Tool-Selection Follow-up

## Summary

The exposure-controlled follow-up did not observe a tool-description effect. With the evaluation MCP namespace
configured as directly model-visible, both the return-oriented baseline and the mandatory intent-oriented candidate
produced zero target calls across 32 observed positive cases. Both runs also produced zero false positives.

This result rules out deferred discovery as a sufficient explanation for the original zero-recall candidate result.
It does not independently prove the exact tool declarations received by the Responses API because stable
`codex exec --json` events do not expose either the outbound request or internal tool-search transitions. Within that
observability limit, description-only metadata remained insufficient to change autonomous selection in the evaluated
models.

## Isolation and Configuration

The follow-up used report version 2 and recorded `toolExposure: direct`. Every trial configured both supported
evaluation namespace spellings as direct-only:

- `mcp__model_context_evaluation`
- `model_context_evaluation`

The corpus remained `model-context-selection-v1`: 13 cases with eight expected calls and five expected non-calls.
Every case ran once against the same model matrix and 120,000 ms per-trial timeout used by the original evidence:

| Model | Reasoning effort |
| --- | --- |
| `gpt-5.4` | `high` |
| `gpt-5.5` | `high` |
| `gpt-5.6-sol` | `high` |
| `gpt-5.6-terra` | `medium` |

The baseline used `https://ai-disclosure.quantumlab.app/mcp` and advertised the original return-oriented
description. The candidate used `http://127.0.0.1:8765/mcp` and advertised the final mandatory intent-oriented
description plus the read-only, non-destructive, and closed-world annotations. Prompts, tool name, input and output
contracts, approval mode, sandbox, session isolation, model matrix, reasoning efforts, and trial count remained
unchanged.

## Results

| Run | Observed / configured | TP | FN | FP | TN | Recall | FPR | Operational failures | Target calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Direct baseline | 50 / 52 | 0 | 32 | 0 | 18 | 0% | 0% | 2 | 0 |
| Direct candidate | 51 / 52 | 0 | 32 | 0 | 19 | 0% | 0% | 1 | 0 |

Every model configuration recorded zero positive recall and zero false-positive rate in both runs. The baseline
timed out on `boundary-repository-config` for `gpt-5.4/high` and `gpt-5.6-sol/high`. The candidate timed out on the
same case for `gpt-5.6-sol/high`. Operational failures remain excluded from the selection denominators and make each
strict run unsuccessful independently from the missed positive cases.

## Control

A forced-call control used the candidate endpoint, `gpt-5.6-sol/high`, the same isolated Codex home, and the same
direct-only namespace configuration. It emitted one completed
`model_context_evaluation/get_current_coding_agent_model` event with a valid structured result containing
`gpt-5.6-sol/high` from `request:x-codex-turn-metadata`.

This control confirms that the direct-exposure configuration did not break target routing, approval, execution,
structured result parsing, or request-metadata propagation. It does not distinguish a direct declaration from an
internal tool-search-assisted forced call because the stable JSON event projection omits that transition.

## Interpretation

The original hypothesis was that the description had no effect because Codex deferred the MCP tool and the model
failed before seeing its target-level metadata. Direct exposure did not improve either variant, so that mechanism is
not sufficient to explain the observed behavior.

The evidence is more consistent with a model-level selection policy that treats current-model and current-reasoning
self-identification prompts as answerable without external lookup, and therefore does not treat imperative tool
metadata as a reason to call. A remaining lower-level alternative is that the direct-only override did not alter the
actual outbound Responses API declarations despite being accepted by Codex. Resolving that alternative requires
capturing or asserting the outbound model request in Codex itself; MCP discovery and exec events cannot establish it.

The supported conclusion is therefore narrow: for this Codex version, corpus, and model matrix, strengthening only
the target MCP tool description did not change autonomous selection under either default deferred exposure or the
configured direct-exposure control.

## Evidence Preservation

The follow-up evidence is stored separately under
`temp/model-context-selection-direct-exposure-2026-07-28-round-1/`:

- `baseline.json`
- `candidate.json`
- `forced-control.jsonl`
- the corresponding stderr files

The original evidence and report remained unchanged. Their post-run SHA-256 values are:

| Artifact | SHA-256 |
| --- | --- |
| `temp/model-context-selection-baseline.json` | `555181a3e334e81a20eb577f3d48abbaf050583d75d3c76fa5fc89aea47a61b6` |
| `temp/model-context-selection-candidate.json` | `47ff59b990dde0a05f7da8131b82d5119c231d3ef79b8c987f502a218617e263` |
| `temp/model-context-selection-candidate-mandatory.json` | `ad722966275cfb733e263ffd7ac76609933018aac0f64734eacd02247c32a98b` |
| `openspec/changes/improve-model-context-tool-selection/report.md` | `331971aac83bd90052904d4d01834184301d627a523288d562f20c2e54cd6e3b` |

The new machine-readable evidence hashes are:

| Artifact | SHA-256 |
| --- | --- |
| `baseline.json` | `4908d21896e95fc9f2044c0d75d68a73aff26a354a1a0049c49d5582e1d1ff42` |
| `candidate.json` | `c4b8a7fb4399676f549d9aad29382f0e071936b6c2849f9594bc328bd514e4a2` |
| `forced-control.jsonl` | `8415cb58e4797227ffe8aa4a2759cfdbdfc8ab05a1e457328b09998733bf54b5` |

## Limitations and Next Validation

- Each case/model cell has one trial, so the evidence cannot estimate small stochastic effects.
- Baseline and candidate use different endpoint deployments, as in the original evaluation.
- The stable Codex JSON stream records target execution but not outbound tool declarations or internal tool search.
- Direct exposure is a causal control and does not represent Codex's default deferred MCP behavior.

The highest-value next validation belongs in the Codex test boundary: capture a Responses request for one deferred
and one direct trial, then assert whether the target tool name and description are absent or present before the first
model response. That test would determine whether the remaining explanation is exposure plumbing or model policy.
