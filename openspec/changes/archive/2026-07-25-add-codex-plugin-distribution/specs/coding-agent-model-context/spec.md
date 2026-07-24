## MODIFIED Requirements

### Requirement: Query active coding agent model context

The system SHALL expose an MCP server identified as `ai-disclosure` with a
`get_current_coding_agent_model` tool that returns the active Codex coding-agent model metadata explicitly supplied
with the current tool request or visible to an authorized local fallback provider.

#### Scenario: Tool request contains model and reasoning effort
- **WHEN** the MCP client calls `get_current_coding_agent_model` and Codex turn metadata contains both model and
  reasoning effort
- **THEN** the system returns the model name, reasoning level, request metadata source, and a known availability
  status

#### Scenario: Tool request contains model without reasoning effort
- **WHEN** the MCP client calls `get_current_coding_agent_model` and Codex turn metadata contains a model but no
  reasoning effort
- **THEN** the system returns the model name, an unknown reasoning level status, the request metadata source, and a
  reason explaining that reasoning effort was not provided

#### Scenario: Local request uses an explicit fallback provider
- **WHEN** a local stdio request contains no supported request metadata and an authorized local provider contains
  model metadata
- **THEN** the system returns the normalized local metadata and identifies its explicit source

### Requirement: Hosted context is exposed through the tool surface

The hosted server SHALL expose `get_current_coding_agent_model` as its canonical model query and MUST NOT derive
per-turn model metadata from `resources/read` requests that lack Codex turn metadata.

#### Scenario: Hosted client discovers tools
- **WHEN** a hosted client sends `tools/list`
- **THEN** `get_current_coding_agent_model` is discoverable with the same output contract as the local tool

#### Scenario: Hosted client requests the model-context resource
- **WHEN** the hosted transport receives a resource query that cannot carry supported per-turn metadata
- **THEN** the hosted server does not advertise or use that resource as a source of the caller's model metadata

#### Scenario: Local client reads the model-context resource
- **WHEN** a local stdio client reads the existing model-context resource
- **THEN** the system continues to return metadata from authorized local fallback providers
