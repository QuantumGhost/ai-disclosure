# hosted-mcp-deployment Specification

## Purpose

Record the retirement of the hosted MCP transport, hosted authentication, hosted telemetry, and deployment targets.
Model context is supplied only through harness hooks, as specified by `coding-agent-model-context`.
## Requirements
### Requirement: Hosted MCP deployment remains retired

The system MUST NOT provide an MCP server, a stdio or Streamable HTTP transport, a hosted request handler, hosted
authentication, hosted rate limiting, hosted telemetry, or a hosted deployment target. Model context MUST be supplied
only through harness hooks as specified by `coding-agent-model-context`.

#### Scenario: Hosted capability is proposed again
- **WHEN** a change reintroduces an MCP server, a hosted endpoint, or hosted authentication
- **THEN** the change is rejected and the hooks-based capability is referenced instead

#### Scenario: Legacy configuration remains on a developer machine
- **WHEN** a local configuration still references the retired hosted endpoint
- **THEN** no repository code reads it and the documentation describes the hook-based migration

