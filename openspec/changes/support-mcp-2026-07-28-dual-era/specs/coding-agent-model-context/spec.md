## ADDED Requirements

### Requirement: Model-context tool publishes an era-independent schema contract

The `get_current_coding_agent_model` tool MUST advertise a concrete no-argument input schema and an output schema
derived from `ModelContextSchema`. Its handler MUST parse Codex turn metadata from request-local
`_meta["x-codex-turn-metadata"]` in both protocol eras, project only supported model and reasoning fields, and
return the same normalized structured and text content regardless of protocol envelope.

#### Scenario: Client inspects the tool input schema

- **WHEN** either protocol era lists `get_current_coding_agent_model`
- **THEN** the tool advertises a concrete object input schema that accepts no tool arguments

#### Scenario: Client inspects the tool output schema

- **WHEN** either protocol era lists `get_current_coding_agent_model`
- **THEN** the tool advertises an output schema covering every valid availability variant represented by
  `ModelContextSchema`

#### Scenario: Protocol eras call the tool with equivalent context

- **WHEN** modern and legacy requests supply equivalent Codex turn metadata
- **THEN** both calls return the same normalized structured content and corresponding text rendering

#### Scenario: Legacy request supplies custom metadata

- **WHEN** a legacy tool call supplies `_meta["x-codex-turn-metadata"]`
- **THEN** the handler parses that object as the request-local model-context source

#### Scenario: Modern request supplies standard and custom metadata

- **WHEN** a modern tool call includes required `io.modelcontextprotocol/*` metadata together with
  `_meta["x-codex-turn-metadata"]`
- **THEN** the handler reads the Codex metadata without rejecting, interpreting, or copying the standard protocol
  metadata into the model-context result

#### Scenario: Codex metadata contains unrelated fields

- **WHEN** either protocol era supplies valid Codex metadata with session, thread, workspace, or other unrelated
  fields
- **THEN** only the supported model and optional reasoning fields survive boundary parsing

#### Scenario: Hosted client discovers model-context capabilities

- **WHEN** a hosted client lists the MCP application's tools and resources through either protocol era
- **THEN** the model-context tool is advertised and the local-only model-context resource is not advertised

#### Scenario: Local client discovers model-context capabilities

- **WHEN** a stdio client lists the MCP application's tools and resources through either protocol era
- **THEN** both the model-context tool and the existing local model-context resource are advertised
