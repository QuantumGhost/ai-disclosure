# codex-plugin-distribution Specification

## Purpose

Define distribution of the AI Disclosure Codex Plugin as an isolated, versioned bundle containing
the disclosure skill and hosted MCP declaration.

## Requirements

### Requirement: Plugin atomically distributes the skill and hosted MCP server

The system SHALL provide a versioned Codex Plugin whose manifest declares both the `ai-disclosure`
skill and an `ai-disclosure` hosted MCP server configuration. The isolated `plugins/` directory
SHALL be the Plugin root and marketplace source.

#### Scenario: Install the plugin from a marketplace

- **WHEN** a user installs the `ai-disclosure` plugin from a registered marketplace
- **THEN** Codex receives both a discoverable `ai-disclosure` skill and an `ai-disclosure` MCP
  server

#### Scenario: Upgrade the plugin

- **WHEN** a user upgrades the `ai-disclosure` plugin to a new version
- **THEN** the skill policy and hosted MCP declaration update as one versioned unit

### Requirement: Plugin uses a stable hosted endpoint

The plugin MCP declaration MUST configure a Streamable HTTP server at
`https://ai-disclosure.quantumlab.app/mcp` and MUST NOT launch a local process, contain an absolute
installation path, require a local Deno runtime, or configure a bearer-token environment variable
for the `AUTH_MODE=none` deployment.

#### Scenario: Plugin is installed into the Codex cache

- **WHEN** Codex installs the plugin into a cache directory that differs from the source repository
- **THEN** the MCP server remains usable because its declaration depends only on the stable hosted
  URL

#### Scenario: Runtime provider changes

- **WHEN** the operator moves the hosted implementation between supported runtime providers without
  changing the custom domain
- **THEN** installed plugin configurations continue to use the same MCP URL

### Requirement: Public MCP names match the product contract

The plugin MCP configuration key MUST be `ai-disclosure`, and the configured server MUST expose
`get_current_coding_agent_model` as the model-reporting tool.

#### Scenario: Codex discovers plugin tools

- **WHEN** Codex initializes the plugin-provided MCP server and lists its tools
- **THEN** the server identity is `ai-disclosure` and the available model-reporting tool is
  `get_current_coding_agent_model`

### Requirement: Installation preserves an explicit trust boundary

The system MUST register the hosted MCP server only through an explicit user-initiated plugin or
marketplace installation and MUST NOT install a runtime, download an executable, or modify Codex
configuration during skill activation.

#### Scenario: Skill is activated without the MCP server installed

- **WHEN** a user installs or invokes only the skill without completing plugin installation
- **THEN** the skill uses the existing model-free fallback and does not attempt to modify the local
  environment

#### Scenario: Hosted MCP server is unavailable

- **WHEN** the plugin is installed but the hosted server cannot be reached or does not provide usable
  model metadata
- **THEN** disclosure generation does not infer model or reasoning data and uses the model-free
  fallback

### Requirement: Local stdio remains an explicit fallback

The project SHALL preserve local stdio for offline operation and local-only fallback providers, but
the plugin MUST NOT install or automatically configure that local server.

#### Scenario: User needs local-only operation

- **WHEN** a user follows the documented manual stdio registration flow
- **THEN** Codex can use the local server independently of the plugin-provided hosted configuration

### Requirement: Distribution contains one canonical policy source

The plugin MUST contain only one maintainable `ai-disclosure` policy source and expose that skill
from a canonical path at `plugins/skills/ai-disclosure/SKILL.md` that follows Agent Skills directory
conventions. The complete Plugin root MUST contain only `.codex-plugin/plugin.json`, `.mcp.json`, and
`skills/ai-disclosure/SKILL.md`.

#### Scenario: Maintainer changes the disclosure policy

- **WHEN** a maintainer updates the `ai-disclosure` instructions
- **THEN** no second independent policy copy requires synchronization

#### Scenario: Marketplace installs the local Plugin source

- **WHEN** Codex resolves the marketplace source at `./plugins`
- **THEN** only the three declared Plugin distribution files are copied and repository application
  or local files remain outside the installation boundary

### Requirement: Project documents the complete plugin lifecycle

The project SHALL document marketplace registration, plugin installation, verification, upgrade,
removal, hosted availability fallback, and migration from the legacy root skill and manually
registered MCP server.

#### Scenario: New user installs the plugin

- **WHEN** a user follows the documented marketplace registration and plugin installation flow
- **THEN** the user can verify skill discovery, MCP registration, and the current-model tool response
  without installing Deno

#### Scenario: User removes the plugin

- **WHEN** a user follows the documented plugin removal flow
- **THEN** Codex no longer loads the skill and MCP declaration provided by the plugin

### Requirement: Distribution manifests are automatically validated

The project SHALL use automated tests to validate the structure, referenced paths, stable URL,
exact MCP names, and critical runtime contract of the plugin, marketplace, and MCP manifests, and
SHALL validate installation in an isolated environment without modifying the developer's real
configuration.

#### Scenario: Manifest contains a local runtime dependency

- **WHEN** the MCP manifest contains a command, installation-relative application path, or
  bearer-token environment setting
- **THEN** automated validation fails and identifies the unsupported plugin dependency

#### Scenario: Manifest names drift from the MCP implementation

- **WHEN** the manifest server or tool name differs from the initialized MCP server contract
- **THEN** automated validation fails and identifies the naming mismatch

#### Scenario: Codex install smoke test runs

- **WHEN** a maintainer runs the distribution verification flow
- **THEN** the Codex CLI checks marketplace and plugin installation using temporary isolated
  configuration
