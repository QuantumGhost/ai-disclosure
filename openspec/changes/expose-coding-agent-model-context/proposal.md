## Why

Coding agents need a reliable way to disclose which model and reasoning level are currently driving
their work, especially when generating commit messages, issues, pull requests, or other audit-facing
artifacts. Today that context is implicit in the agent runtime and cannot be queried through a
stable local interface.

## What Changes

- Add a Deno-based MCP server that exposes the active coding agent model context.
- Support reading the model name and reasoning level from coding agent hook/context input in the
  first version.
- Provide MCP protocol support while keeping general helper code on Deno built-ins or Deno standard
  library, with Zod or JSON Schema validation libraries allowed when validation is needed.
- Scope the initial implementation to Codex-oriented runtime/context conventions.
- Return explicit unavailable/unknown states when the hook context does not contain model or
  reasoning data.

## Capabilities

### New Capabilities

- `coding-agent-model-context`: Provides a local MCP capability for coding agents to query the
  current model name and reasoning level derived from their hook/context environment.

### Modified Capabilities

## Impact

- Adds a new MCP server entry point implemented for the Deno runtime.
- Introduces configuration and documentation for running the server from a coding agent environment.
- Adds tests or fixtures for parsing supported Codex hook/context payloads and unknown-context
  fallback behavior.
- Does not change existing disclosure text generation behavior until a later implementation wires
  this MCP capability into callers.
