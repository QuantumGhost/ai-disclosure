## MODIFIED Requirements

### Requirement: Package dependencies follow the documented direction

The result package MUST have no repository package dependency and MAY be imported by every package that defines or consumes an expected failure. The model-context package MUST otherwise have no repository package dependency. The MCP package MAY depend on model-context; the hosted package MAY depend on MCP and model-context; and the process package MAY depend on hosted, MCP, and model-context. Runtime packages MUST NOT depend on deployment, smoke, or lint tooling packages.

#### Scenario: Expected failure package is inspected

- **WHEN** a runtime or deployment package defines or consumes a repository-owned result failure
- **THEN** it imports the constrained result contract through the result package's public entry module

#### Scenario: Lower-level package is inspected

- **WHEN** imports from the result, model-context, or MCP package are reviewed
- **THEN** they do not reference a higher-level runtime adapter or repository tooling package

#### Scenario: Runtime package uses tooling code

- **WHEN** a hosted, MCP, model-context, process, or result module attempts to import deployment, smoke, or lint tooling
- **THEN** repository architecture validation rejects the dependency direction

#### Scenario: Tooling exercises runtime behavior

- **WHEN** deployment or smoke tooling needs runtime-owned behavior
- **THEN** it consumes an explicit public runtime package interface without becoming a dependency of runtime code
