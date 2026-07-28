## Why

Some capable models answer questions about their active model or reasoning level without calling the available
`get_current_coding_agent_model` tool. The current MCP metadata describes the returned data but not the user intents
that should select the tool, and the existing smoke coverage forces calls by name instead of measuring autonomous
tool selection.

## What Changes

- Make the model-context tool metadata explicitly cover direct and indirect questions about the active Codex model,
  model version, reasoning effort, and reasoning level.
- Tell tool-using models not to substitute self-identification, defaults, configuration, or prior context for the
  request-scoped tool result.
- Preserve the public tool name and response contract while adding accurate read-only and side-effect annotations.
- Introduce a model-driven evaluation that presents natural-language prompts without naming or requiring the tool,
  records whether Codex selects it, and scores expected calls and expected non-calls separately.
- Define a labelled prompt corpus containing direct, indirect, paraphrased, multilingual, boundary, and negative
  cases, with deterministic unit coverage for corpus validation and result scoring.
- Keep the existing protocol smoke tests as transport and metadata-propagation checks rather than treating them as
  tool-selection evidence.
- Add a follow-up exposure-controlled evaluation that distinguishes Codex's default deferred MCP discovery path from
  a direct model-visible tool declaration, and records the selected exposure mode in each new report.

## Capabilities

### New Capabilities

- `model-context-tool-selection-evaluation`: Defines the prompt corpus, execution contract, observations, scoring,
  and reporting for evaluating autonomous selection of the current-model MCP tool across configured Codex models.

### Modified Capabilities

- `coding-agent-model-context`: Extends the public MCP tool contract with intent-oriented selection metadata and
  accurate read-only annotations while preserving its name, inputs, response states, and trust boundaries.

## Impact

- Updates MCP tool registration metadata and its contract tests without changing the tool name or response JSON.
- Adds Deno evaluation tooling, labelled fixtures, deterministic parser and scorer unit tests, and an explicit task
  for running model-dependent evaluations separately from deterministic test suites.
- Extends Codex smoke or evaluation support to observe autonomous MCP calls without forcing a tool name in the user
  prompt.
- Does not add a framework, change hosted authentication, alter request metadata handling, or make model-dependent
  evaluation results a deterministic unit-test requirement.
- Preserves the original baseline and candidate evidence unchanged; exposure-controlled runs use separately named
  report artifacts and an additive report schema.
