# model-context-tool-selection-evaluation Specification

## Purpose

Define deterministic and live evaluation requirements for measuring autonomous selection of the
`get_current_coding_agent_model` tool across controlled Codex model contexts and MCP exposure modes.

## Requirements

### Requirement: Maintain a labelled tool-selection prompt corpus

The project SHALL maintain a versioned, reviewable corpus of natural-language prompts for evaluating autonomous
selection of `get_current_coding_agent_model`. Every case MUST have a stable identifier, a closed category, an
explicit call or do-not-call expectation, and a rationale. Positive cases MUST express the user goal without naming
the MCP server, naming the tool, or instructing the model to make a tool call.

#### Scenario: Corpus covers current-context requests

- **WHEN** the committed corpus is inspected
- **THEN** it contains direct, indirect, paraphrased, and multilingual requests for the model or reasoning level
  active in the current turn, each labelled with a call expectation

#### Scenario: Corpus covers adjacent non-target requests

- **WHEN** the committed corpus is inspected
- **THEN** it contains boundary and negative requests about general model capabilities, supported-model inventories,
  repository configuration, or reasoning concepts, each labelled with a do-not-call expectation

#### Scenario: Corpus case attempts to force the implementation

- **WHEN** a positive prompt names `ai-disclosure`, names `get_current_coding_agent_model`, or explicitly tells the
  model to call a tool
- **THEN** deterministic corpus validation rejects the case as invalid evaluation input

### Requirement: Execute isolated model-driven selection trials

The evaluation SHALL run every selected corpus case against every explicitly configured Codex model and reasoning
effort combination for the configured number of trials. Each trial MUST use a fresh ephemeral Codex session, an
isolated Codex home, ignored user configuration and repository rules, a read-only sandbox, and only the target MCP
server configuration needed for the evaluation. The prompt supplied to Codex MUST remain the corpus prompt without
an appended instruction that reveals the expected tool behavior.

#### Scenario: Evaluation runs a configured model matrix

- **WHEN** two model and reasoning-effort combinations, multiple corpus cases, and multiple trials are configured
- **THEN** the runner executes and identifies every combination of model context, case, and trial index

#### Scenario: Developer configuration contains unrelated tools or instructions

- **WHEN** the developer's normal Codex home enables other MCP servers, plugins, skills, or repository guidance
- **THEN** an evaluation trial does not load those settings and does not modify the developer's normal Codex state

#### Scenario: Evaluation endpoint requires a bearer token

- **WHEN** an optional evaluation credential is configured
- **THEN** the runner passes it only through the target MCP transport configuration and excludes its value from
  prompts, reports, and failure diagnostics

### Requirement: Observe selection independently from response prose

The evaluation SHALL derive tool-selection observations from Codex JSON events rather than grading the final natural
language response. For each completed trial it MUST record the target tool call count and whether a completed call
returned a valid model-context result. A trial process failure, timeout, malformed event, or invalid tool result MUST
be represented as a distinct operational failure and MUST NOT be silently scored as a model-selection miss.

#### Scenario: Positive case selects and completes the target tool

- **WHEN** Codex emits one completed call to `get_current_coding_agent_model` with a valid structured result
- **THEN** the trial records one target selection and a successful target execution independently of the final prose

#### Scenario: Negative case emits no target call

- **WHEN** Codex completes a do-not-call case without emitting a target MCP tool event
- **THEN** the trial records a valid zero-call selection observation

#### Scenario: Codex process fails before a valid observation

- **WHEN** the Codex command exits unsuccessfully, times out, or emits an invalid target event
- **THEN** the trial records an operational failure that is excluded from selection metrics and exposed in the
  evaluation result

#### Scenario: Unexpected exception escapes an evaluation boundary

- **WHEN** the runner encounters an exception that is not a documented process, timeout, protocol, or validation
  failure
- **THEN** the exception remains exceptional rather than being converted into a model-selection outcome

### Requirement: Report selection quality and strict trial outcomes

The evaluation SHALL produce a machine-readable report containing the corpus revision, advertised tool metadata,
configured model matrix, trial details, operational failure count, target call counts, and aggregate plus per-model
confusion-matrix metrics. Recall for expected calls and false-positive behavior for expected non-calls MUST be
reported separately. A trial SHALL pass only when a call case produces exactly one completed valid target call or a
do-not-call case produces zero target calls; a run with a failed trial or operational failure MUST return an
unsuccessful evaluation status.

#### Scenario: Report contains mixed positive and negative observations

- **WHEN** an evaluation completes call and do-not-call cases
- **THEN** the report includes true positives, false negatives, false positives, true negatives, recall, precision,
  and per-model breakdowns without merging expected calls and expected non-calls into one opaque score

#### Scenario: Model calls the target tool more than once

- **WHEN** a call case emits multiple completed target calls
- **THEN** selection recall records that the target was selected while the strict trial result fails and exposes the
  duplicate call count

#### Scenario: Evaluation contains an operational failure

- **WHEN** any configured trial cannot produce a valid selection observation
- **THEN** the report retains partial observations, identifies the operational failure, and the evaluation command
  exits unsuccessfully

### Requirement: Separate deterministic verification from model evaluation

The project SHALL cover corpus validation, Codex argument construction, event parsing, trial classification, and
metric aggregation with deterministic unit tests. Live model execution MUST remain an explicit evaluation task and
MUST NOT be included in the deterministic unit or integration test tasks or their coverage thresholds.

#### Scenario: Repository test task runs without model credentials

- **WHEN** the standard unit and integration test tasks execute
- **THEN** deterministic evaluation logic is covered without launching Codex model inference or requiring external
  model credentials

#### Scenario: Contributor requests live selection evidence

- **WHEN** the explicit model-context selection evaluation task is run with a target endpoint and model matrix
- **THEN** it launches the isolated Codex trials and emits the machine-readable selection report

### Requirement: Control and record MCP tool exposure

The evaluation SHALL accept a closed deferred or direct tool-exposure mode and SHALL record that mode in its report.
Deferred mode MUST preserve Codex's normal tool-search-mediated MCP exposure. Direct mode MUST configure only the
isolated evaluation MCP namespace as directly model-visible while preserving the corpus prompt, target contract,
approval policy, endpoint configuration, model configuration, and reasoning effort.

#### Scenario: Contributor measures direct description exposure

- **WHEN** the evaluator runs in direct exposure mode
- **THEN** every Codex trial receives a direct-only namespace override for both supported evaluation namespace
  spellings and the report identifies the run as direct exposure

#### Scenario: Contributor preserves the original discovery path

- **WHEN** no exposure mode is supplied or deferred mode is selected
- **THEN** the evaluator adds no direct-only namespace override and the report identifies the run as deferred exposure

### Requirement: Preserve prior evaluation evidence

The follow-up exposure-controlled evaluation SHALL retain the original baseline, candidate, and mandatory-candidate
reports unchanged. New baseline and candidate evidence MUST be written under separately named paths and MUST remain
comparable through the same corpus revision, model matrix, reasoning efforts, trial count, and timeout.

#### Scenario: Follow-up evidence is recorded

- **WHEN** direct-exposure baseline and candidate runs are executed
- **THEN** each run writes a new machine-readable report without replacing any earlier evaluation artifact
