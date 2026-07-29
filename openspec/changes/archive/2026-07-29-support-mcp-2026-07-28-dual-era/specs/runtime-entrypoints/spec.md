## ADDED Requirements

### Requirement: Stdio entrypoint supports modern and legacy MCP eras

The stdio adapter SHALL use the shared MCP application factory to support MCP `2026-07-28` and supported
initialization-based legacy revisions. Legacy compatibility MUST remain enabled for both default and explicit stdio
startup, and stdio protocol dependencies MUST remain outside the serverless dependency graph.

#### Scenario: Legacy client uses default stdio startup

- **WHEN** a legacy client launches `main.ts` without a process-mode argument and sends an initialize request
- **THEN** the stdio server completes the legacy lifecycle and exposes the existing model-context capabilities

#### Scenario: Legacy client uses explicit stdio startup

- **WHEN** a legacy client launches `main.ts stdio` and sends an initialize request
- **THEN** the stdio server provides the same legacy behavior as default startup

#### Scenario: Modern client uses stdio

- **WHEN** a modern client connects through stdio and sends `server/discover` followed by a self-contained request
  with per-request metadata
- **THEN** the server handles the request without an initialize exchange and exposes the same MCP application

#### Scenario: Protocol eras expose equivalent application behavior

- **WHEN** modern and legacy stdio clients perform equivalent tool and supported resource operations
- **THEN** both receive the same domain behavior, schemas, tool names, resource URIs, and local fallback semantics

#### Scenario: One stdio process selects its connected client era

- **WHEN** a stdio process accepts a client connection and detects its protocol era
- **THEN** that process serves the selected era for the connection while its MCP application remains independent of
  era-specific transport logic

#### Scenario: Cloudflare Worker is bundled after the stdio migration

- **WHEN** Wrangler builds `serverless.ts` without Node compatibility mode
- **THEN** the static dependency graph excludes the stdio server package and process-only compatibility code
