# coding-agent-model-context Specification

## Purpose

Define local and hosted MCP capabilities that expose explicit Codex model and reasoning context
without inferring disclosure data that is absent from authorized request or runtime sources.
## Requirements
### Requirement: Query active coding agent model context

The system SHALL expose an MCP server identified as `ai-disclosure` with a
`get_current_coding_agent_model` tool that returns the active Codex coding-agent model metadata
explicitly supplied with the current tool request or visible to an authorized local fallback
provider.

#### Scenario: Tool request contains model and reasoning effort

- **WHEN** the MCP client calls `get_current_coding_agent_model` and Codex turn metadata contains
  both model and reasoning effort
- **THEN** the system returns the model name, reasoning level, request metadata source, and a known
  availability status

#### Scenario: Tool request contains model without reasoning effort

- **WHEN** the MCP client calls `get_current_coding_agent_model` and Codex turn metadata contains a
  model but no reasoning effort
- **THEN** the system returns the model name, an unknown reasoning level status, the request
  metadata source, and a reason explaining that reasoning effort was not provided

#### Scenario: Local request uses an explicit fallback provider

- **WHEN** a local stdio request contains no supported request metadata and an authorized local
  provider contains model metadata
- **THEN** the system returns the normalized local metadata and identifies its explicit source

### Requirement: Avoid inferred model disclosure data

The system MUST NOT infer model name or reasoning level from defaults, model families, repository
files, prior disclosure text, hosting environment values, or unrelated fields when explicit request
or authorized local runtime context is unavailable.

#### Scenario: Explicit context is unavailable

- **WHEN** the MCP client queries model context and no supported request metadata or authorized
  local context data is available
- **THEN** the system returns an unavailable status with no fabricated model name or reasoning level

#### Scenario: Request metadata has unrecognized fields

- **WHEN** the Codex turn metadata object does not include a recognized model field
- **THEN** the system returns an unavailable status, identifies the request metadata source, and
  does not guess from other metadata fields

#### Scenario: Hosted process environment resembles model context

- **WHEN** a hosted request has no supported turn metadata but the server process environment
  contains model-like values
- **THEN** the system ignores those values and returns an unavailable result

### Requirement: Support Codex-oriented context inputs

The system SHALL support Codex MCP request metadata as the first context source and SHALL preserve
configured files and environment variables as local stdio fallback sources.

#### Scenario: Context is provided through MCP request metadata

- **WHEN** a `tools/call` request contains an object at `_meta["x-codex-turn-metadata"]` with a
  recognized model field
- **THEN** the system reads `model` and optional `reasoning_effort`, normalizes them, and ignores
  unrelated fields

#### Scenario: Request metadata and local fallback are both present

- **WHEN** a local tool request contains supported request metadata and a local file or environment
  provider is also available
- **THEN** the system uses the request metadata for that tool call

#### Scenario: Context is provided through a configured JSON file

- **WHEN** the local stdio server is configured with a path to a Codex context JSON file and request
  metadata is unavailable
- **THEN** the system reads that file, parses supported model fields, and exposes the normalized
  result through MCP

#### Scenario: Context is provided through environment variables

- **WHEN** the local stdio server has supported Codex model context environment variables and no
  higher-precedence source is available
- **THEN** the system reads those variables and exposes the normalized result through MCP

### Requirement: Use Deno runtime and validation boundaries

The system SHALL run local and hosted MCP entry points under Deno, use purpose-built validation
libraries when validation is needed, and otherwise limit helper code to Deno built-in APIs or Deno
standard library.

#### Scenario: Local server starts under Deno

- **WHEN** the stdio entry point is launched with Deno
- **THEN** the system starts the MCP stdio server without requiring Node.js runtime, an npm-based
  application framework, or a separate bundling step

#### Scenario: Hosted handler starts under Deno

- **WHEN** the Streamable HTTP entry point is deployed to a compatible Web Standard runtime
- **THEN** the system handles MCP requests without requiring Node.js-specific HTTP APIs or a
  separate bundling step

#### Scenario: Static input validation is needed

- **WHEN** the implementation validates a static input shape known ahead of time
- **THEN** the system uses Zod for typed validation rather than hand-rolled broad validation logic

#### Scenario: Dynamic JSON Schema validation is needed

- **WHEN** the implementation validates input against a JSON Schema discovered at runtime
- **THEN** the system uses an appropriate JSON Schema validation library

#### Scenario: Non-validation helper code is implemented

- **WHEN** the implementation adds file reading, environment handling, HTTP handling, CLI handling,
  or tests that do not require validation libraries
- **THEN** that helper code uses Deno built-in APIs or Deno standard library rather than additional
  third-party libraries

### Requirement: Treat request metadata as sensitive untrusted input

The system MUST validate Codex request metadata as untrusted input, project it to only the fields
needed for model disclosure, and MUST NOT use it for authorization, billing, or other
security-sensitive decisions.

#### Scenario: Request contains additional Codex turn fields

- **WHEN** the request metadata contains session, thread, sandbox, workspace, Git, or other
  unrelated fields
- **THEN** the context provider discards those fields and retains only the normalized model and
  optional reasoning effort for the duration of the request

#### Scenario: Client supplies a forged model value

- **WHEN** a client supplies a syntactically valid but unverified model value
- **THEN** the system may report it as client-supplied disclosure context but does not grant access
  or alter security policy based on that value

### Requirement: Hosted context is exposed through the tool surface

The hosted server SHALL expose `get_current_coding_agent_model` as its canonical model query and
MUST NOT derive per-turn model metadata from `resources/read` requests that lack Codex turn
metadata.

#### Scenario: Hosted client discovers tools

- **WHEN** a hosted client sends `tools/list`
- **THEN** `get_current_coding_agent_model` is discoverable with the same output contract as the
  local tool

#### Scenario: Hosted client requests the model-context resource

- **WHEN** the hosted transport receives a resource query that cannot carry supported per-turn
  metadata
- **THEN** the hosted server does not advertise or use that resource as a source of the caller's
  model metadata

#### Scenario: Local client reads the model-context resource

- **WHEN** a local stdio client reads the existing model-context resource
- **THEN** the system continues to return metadata from authorized local fallback providers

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
