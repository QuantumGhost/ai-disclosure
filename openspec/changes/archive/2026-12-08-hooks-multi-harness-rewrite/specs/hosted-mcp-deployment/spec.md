## ADDED Requirements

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

## REMOVED Requirements

### Requirement: Hosted endpoint uses stateless Streamable HTTP

### Requirement: Hosted requests remain isolated

### Requirement: Transport adapters share one application contract

### Requirement: Hosted runtime uses Web Standard interfaces

### Requirement: Hosted application configuration is platform-neutral

### Requirement: Hosted endpoint enforces security controls

### Requirement: Hosted authentication is replaceable middleware

### Requirement: Hosted application omits in-process rate limiting

### Requirement: Hosted observability excludes sensitive metadata

### Requirement: Hosted protocol behavior is automatically verified

### Requirement: Modern hosted requests use MCP 2026-07-28 protocol semantics
