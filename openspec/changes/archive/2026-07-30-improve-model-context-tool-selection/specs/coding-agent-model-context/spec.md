## ADDED Requirements

### Requirement: Advertise intent-oriented model-context tool metadata

The system SHALL describe `get_current_coding_agent_model` in terms of the user intents that require current-turn
model context. The advertised description MUST identify direct and indirect questions about the active Codex model,
model version, reasoning effort, or reasoning level as selection conditions, and MUST identify model-naming output as
a condition that requires resolving the active model first. It MUST scope those conditions to the current turn so
that general model documentation, supported-model inventories, and configuration explanations are not presented as
reasons to call the tool.

#### Scenario: User asks directly for active model context

- **WHEN** an MCP client discovers the tool before handling a request for the active model and reasoning level
- **THEN** the advertised description identifies that current-turn request as a reason to select the tool

#### Scenario: User describes the same intent indirectly

- **WHEN** a request asks what model the coding agent is using or what reasoning intensity applies without using the
  tool's protocol name
- **THEN** the advertised description still identifies the request as a reason to select the tool

#### Scenario: Output must name the active model

- **WHEN** a workflow will produce text that must name the active Codex model
- **THEN** the advertised description identifies resolving current model context as a prerequisite

#### Scenario: Request concerns general model information

- **WHEN** a request asks about available models, model configuration, or reasoning-level concepts without asking
  for values active in the current turn
- **THEN** the advertised description does not present that general request as a reason to select the tool

### Requirement: Discourage unsupported model self-identification

The advertised tool description MUST instruct tool-using models to use the tool result instead of self-identification,
defaults, configuration, or prior conversation context when answering questions about the active model or reasoning
level. It MUST state that only explicitly available current-request context is returned and that the result may be
unavailable.

#### Scenario: Model has an alternative source for its identity

- **WHEN** a tool-using model could answer an active-model question from its own identity, defaults, configuration,
  or prior context
- **THEN** the tool description directs it to use `get_current_coding_agent_model` instead

#### Scenario: Explicit current context is unavailable

- **WHEN** the tool cannot resolve explicitly supplied request metadata or an authorized local fallback
- **THEN** its advertised description permits an unavailable result without encouraging the model to guess

### Requirement: Publish accurate model-context tool annotations

The system SHALL advertise `get_current_coding_agent_model` as read-only, non-destructive, and closed-world through
MCP tool annotations. These metadata changes MUST preserve the public tool name, empty input contract, structured
response states, and request-metadata trust boundary.

#### Scenario: Client discovers tool safety metadata

- **WHEN** an MCP client lists the model-context tool
- **THEN** the tool has `readOnlyHint` set to `true`, `destructiveHint` set to `false`, and `openWorldHint` set to
  `false`

#### Scenario: Existing client calls the enriched tool contract

- **WHEN** a client calls `get_current_coding_agent_model` with its existing empty input
- **THEN** the server returns the existing model-context response contract without requiring a client migration
