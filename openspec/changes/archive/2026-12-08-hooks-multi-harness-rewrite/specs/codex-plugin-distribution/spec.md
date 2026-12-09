## ADDED Requirements

### Requirement: Hosted-MCP Codex plugin distribution remains retired

The system MUST NOT distribute a Codex plugin that declares an MCP server, a hosted endpoint, or a bearer-token
environment variable, and the only supported plugin layout MUST be the multi-harness layout specified by
`multi-harness-plugin-distribution`.

#### Scenario: MCP declaration is proposed again
- **WHEN** a change adds an `mcpServers` declaration, a hosted URL, or a local runtime dependency to a plugin manifest
- **THEN** the change is rejected and the hooks-based layout is referenced instead

#### Scenario: Legacy plugin source is inspected
- **WHEN** a maintainer reads the repository marketplace entry
- **THEN** it resolves to `./plugins/codex` and declares no remote endpoint

## REMOVED Requirements

### Requirement: Plugin atomically distributes the skill and hosted MCP server

### Requirement: Plugin uses a stable hosted endpoint

### Requirement: Public MCP names match the product contract

### Requirement: Installation preserves an explicit trust boundary

### Requirement: Local stdio remains an explicit fallback

### Requirement: Distribution contains one canonical policy source

### Requirement: Project documents the complete plugin lifecycle

### Requirement: Distribution manifests are automatically validated
