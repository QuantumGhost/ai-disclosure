## ADDED Requirements

### Requirement: Server and serverless process entrypoints remain retired

The repository MUST NOT expose a standalone server process, a stdio or HTTP server entrypoint, a serverless handler, or
a deployment manifest. Every executable entrypoint MUST be either a committed harness bundle described by
`multi-harness-plugin-distribution` or a repository tool executed through pnpm scripts.

#### Scenario: Runtime entrypoint is proposed again
- **WHEN** a change adds a root server entrypoint, a serverless handler, or a deployment manifest
- **THEN** the change is rejected and the committed bundle contract is referenced instead

#### Scenario: Repository tooling is executed
- **WHEN** a maintainer runs a repository script
- **THEN** it executes a built bundle or a test runner and starts no long-lived listener

## REMOVED Requirements

### Requirement: Repository exposes two public TypeScript runtime entrypoints

### Requirement: Process entrypoint selects stdio or self-hosted service mode

### Requirement: Serverless entrypoint supports both native hosted runtimes

### Requirement: Serverless dependency graph remains process-independent

### Requirement: Deployment definitions use the two-entrypoint contract

### Requirement: Entrypoint consolidation preserves application behavior

### Requirement: Stdio entrypoint supports modern and legacy MCP eras
