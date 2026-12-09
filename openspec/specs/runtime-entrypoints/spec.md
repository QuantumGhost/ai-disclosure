# runtime-entrypoints Specification

## Purpose

Record the retirement of the standalone server process, serverless handler, and deployment manifests. Every executable
entrypoint is either a committed harness bundle described by `multi-harness-plugin-distribution` or a repository tool
run through pnpm scripts.
## Requirements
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

