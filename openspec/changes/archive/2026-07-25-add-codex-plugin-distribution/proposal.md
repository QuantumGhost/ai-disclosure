## Why

The `ai-disclosure` skill and its model-reporting MCP server are still installed separately, while the existing
plugin plan assumes every user must run a bundled local Deno server. Hosted MCP support now receives the same
request-scoped Codex model metadata, so the plugin can provide a zero-runtime installation and replace the
overloaded `model-context` public naming before either the plugin or tool contract is published.

## What Changes

- Package the `ai-disclosure` skill and a hosted Streamable HTTP MCP declaration as one versioned Codex Plugin rooted
  at the isolated `plugins/` directory.
- **BREAKING** Rename the MCP server configuration and protocol identity from `coding-agent-model-context` to
  `ai-disclosure`.
- **BREAKING** Rename the public tool from `get_coding_agent_model_context` to
  `get_current_coding_agent_model` while preserving its response schema and unavailable fallback behavior.
- Point the plugin MCP declaration at `https://ai-disclosure.quantumlab.app/mcp` using `AUTH_MODE=none`, without a
  bearer-token setting or a local Deno runtime dependency.
- Keep local stdio as an explicitly documented offline or local-provider fallback rather than a plugin-installed
  dependency.
- Add manifest, naming-contract, hosted-availability, installation, upgrade, and removal verification.

## Capabilities

### New Capabilities

- `codex-plugin-distribution`: Defines atomic distribution of the `ai-disclosure` skill and hosted MCP declaration,
  including installation, lifecycle, availability fallback, and manifest validation.

### Modified Capabilities

- `coding-agent-model-context`: Changes the public MCP server and tool names while preserving request metadata,
  response states, trust boundaries, and local fallback semantics.

## Impact

- Adds Codex Plugin, marketplace, and hosted MCP manifests with `plugins/` as the complete distribution boundary,
  without bundling application source or requiring Deno on user machines.
- Updates the MCP server identity, tool registration, skill instructions, smoke utilities, tests, and documentation.
- Requires a stable production hostname and an operator-owned unauthenticated hosted deployment before publishing
  the plugin.
- Does not change the tool response JSON shape, Codex request metadata key, hosted runtime adapters, or disclosure
  wording.
