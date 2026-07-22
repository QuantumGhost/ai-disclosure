## ADDED Requirements

### Requirement: Plugin atomically distributes the skill and MCP server

The system SHALL provide a versioned Codex Plugin whose manifest declares both the `ai-disclosure`
skill and the `coding-agent-model-context` MCP server configuration.

#### Scenario: Install the plugin from a marketplace

- **WHEN** a user installs the `ai-disclosure` plugin from a registered marketplace
- **THEN** Codex receives both a discoverable `ai-disclosure` skill and a registered model-context
  MCP server

#### Scenario: Upgrade the plugin

- **WHEN** a user upgrades the `ai-disclosure` plugin to a new version
- **THEN** the skill policy and MCP declaration update as one versioned unit

### Requirement: MCP server starts from any installation location

The plugin MCP declaration MUST start the bundled Deno stdio server using paths relative to the
plugin root and MUST NOT contain absolute paths to a developer workspace or user home directory.

#### Scenario: Plugin is installed into the Codex cache

- **WHEN** Codex installs the plugin into a cache directory that differs from the source repository
- **THEN** the MCP client resolves and starts `main.ts` from the plugin-relative working directory

#### Scenario: Supported context is provided through environment variables

- **WHEN** the Codex process provides any supported model-context environment variable
- **THEN** the MCP server process can read the explicitly forwarded variable and return a normalized
  result

### Requirement: Installation preserves an explicit trust boundary

The system MUST register the MCP server only through an explicit user-initiated plugin or
marketplace installation and MUST NOT install a runtime, download an executable, or modify Codex
configuration during skill activation.

#### Scenario: Skill is activated without the MCP server installed

- **WHEN** a user installs or invokes only the skill without completing plugin installation
- **THEN** the skill uses the existing model-free fallback and does not attempt to modify the local
  environment

#### Scenario: Deno runtime is unavailable

- **WHEN** the plugin is installed but the local Deno server cannot be executed
- **THEN** disclosure generation does not infer model or reasoning data and uses the unavailable
  fallback

### Requirement: Distribution contains one canonical policy source

The plugin MUST contain only one maintainable `ai-disclosure` policy source and expose that skill
from a canonical path that follows Agent Skills directory conventions.

#### Scenario: Maintainer changes the disclosure policy

- **WHEN** a maintainer updates the `ai-disclosure` instructions
- **THEN** no second independent policy copy requires synchronization

### Requirement: Project documents the complete plugin lifecycle

The project SHALL document Codex Plugin prerequisites, marketplace registration, installation,
verification, upgrade, removal, and migration from the legacy root skill path.

#### Scenario: New user installs the plugin

- **WHEN** a user follows the documented marketplace registration and plugin installation flow
- **THEN** the user can verify skill discovery, MCP registration, and the model-context tool
  response

#### Scenario: User removes the plugin

- **WHEN** a user follows the documented plugin removal flow
- **THEN** Codex no longer loads the skill and MCP declaration provided by the plugin

### Requirement: Distribution manifests are automatically validated

The project SHALL use automated tests to validate the structure, referenced paths, and critical
runtime contract of the plugin, marketplace, and MCP manifests, and SHALL validate installation in
an isolated environment without modifying the developer's real configuration.

#### Scenario: Manifest references an invalid path

- **WHEN** a plugin or MCP manifest references a missing file or an absolute development path
- **THEN** automated validation fails and identifies the invalid reference

#### Scenario: Codex install smoke test runs

- **WHEN** a maintainer runs the distribution verification flow
- **THEN** the Codex CLI checks marketplace and plugin installation using temporary isolated
  configuration
