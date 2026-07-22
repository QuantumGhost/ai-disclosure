# coding-agent-model-context Specification

## Purpose

Define a local MCP capability that exposes the active Codex model and reasoning context without
inferring disclosure data that is absent from the runtime environment.

## Requirements

### Requirement: Query active coding agent model context

The system SHALL provide an MCP query capability that returns the active Codex coding agent model
context visible to the MCP server process.

#### Scenario: Context contains model and reasoning level

- **WHEN** the MCP client queries the model context and the Codex hook/context contains both model
  and reasoning level
- **THEN** the system returns the model name, reasoning level, context source, and a known
  availability status

#### Scenario: Context contains model without reasoning level

- **WHEN** the MCP client queries the model context and the Codex hook/context contains a model but
  no reasoning level
- **THEN** the system returns the model name, an unknown reasoning level status, the context source,
  and a reason explaining that reasoning level was not provided

### Requirement: Avoid inferred model disclosure data

The system MUST NOT infer model name or reasoning level from defaults, model families, repository
files, or prior disclosure text when explicit runtime context is unavailable.

#### Scenario: Runtime context is unavailable

- **WHEN** the MCP client queries the model context and no supported Codex hook/context data is
  available
- **THEN** the system returns an unavailable status with no fabricated model name or reasoning level

#### Scenario: Runtime context has unrecognized fields

- **WHEN** the MCP client queries the model context and the available context payload does not
  include recognized model fields
- **THEN** the system returns an unknown or unavailable status and includes the inspected context
  source without guessing missing values

### Requirement: Support Codex-oriented context inputs

The system SHALL support Codex-oriented hook/context inputs as the first-version source for model
and reasoning data.

#### Scenario: Context is provided through a configured JSON file

- **WHEN** the server is configured with a path to a Codex context JSON file
- **THEN** the system reads that file, parses supported model fields, and exposes the normalized
  result through MCP

#### Scenario: Context is provided through environment variables

- **WHEN** the server process has supported Codex model context environment variables
- **THEN** the system reads those variables and exposes the normalized result through MCP

### Requirement: Use Deno runtime and validation boundaries

The system SHALL run under Deno, use purpose-built validation libraries when validation is needed,
and otherwise limit helper code to Deno built-in APIs or Deno standard library.

#### Scenario: Server starts under Deno

- **WHEN** the MCP server entry point is launched with Deno
- **THEN** the system starts the MCP stdio server without requiring Node.js runtime, npm-based
  application framework code, or a separate bundling step

#### Scenario: Static input validation is needed

- **WHEN** the implementation validates a static input shape known ahead of time
- **THEN** the system uses Zod for typed validation rather than hand-rolled broad validation logic

#### Scenario: Dynamic JSON Schema validation is needed

- **WHEN** the implementation validates input against a JSON Schema discovered at runtime
- **THEN** the system uses an appropriate JSON Schema validation library

#### Scenario: Non-validation helper code is implemented

- **WHEN** the implementation adds file reading, environment handling, CLI handling, or tests that
  do not require validation libraries
- **THEN** that helper code uses Deno built-in APIs or Deno standard library rather than additional
  third-party libraries
