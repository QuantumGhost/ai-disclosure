# runtime-entrypoints Specification

## Purpose

Defines the public process and serverless runtime entrypoints, their dependency boundaries, supported deployment
references, import-safety guarantees, and root-level TypeScript source layout.
## Requirements
### Requirement: Repository exposes two public TypeScript runtime entrypoints

The repository MUST expose exactly `main.ts` and `serverless.ts` as root-level TypeScript program files. All other
application implementation, runtime adapter, and smoke-utility TypeScript files MUST reside within an owning source
package under `src/`. Unit-test TypeScript files MUST remain colocated with their source packages under `src/`, while
integration-test TypeScript files MUST reside under the root `tests/` directory. The root entrypoints MUST compose
explicit public package entry modules rather than import package-private implementation modules.

#### Scenario: Root TypeScript inventory is inspected

- **WHEN** the committed root-level TypeScript files are enumerated
- **THEN** the inventory contains only `main.ts` and `serverless.ts`

#### Scenario: Internal TypeScript source is added

- **WHEN** implementation, adapter, or smoke-utility TypeScript code is introduced or relocated
- **THEN** it is placed within the purpose-specific source package that owns its design knowledge

#### Scenario: Unit test is added

- **WHEN** a TypeScript unit test is introduced or relocated
- **THEN** it remains colocated with its applicable source package under `src/`

#### Scenario: Integration test is added

- **WHEN** a TypeScript integration test is introduced or relocated
- **THEN** it is placed under the root `tests/` tree according to the repository's integration-test organization rules

#### Scenario: Root entrypoint composes a package

- **WHEN** `main.ts` or `serverless.ts` delegates startup or request handling to source code
- **THEN** it imports an explicit public package entry module and does not reach into a package-private module

#### Scenario: Project metadata is retained

- **WHEN** documentation, OpenSpec artifacts, Deno or Wrangler configuration, container definitions, or deployment
  manifests require conventional non-`src` locations
- **THEN** those non-TypeScript project files may remain in their tool-appropriate locations without creating another
  runtime entrypoint

### Requirement: Process entrypoint selects stdio or self-hosted service mode
`main.ts` SHALL be the only public process entrypoint and SHALL delegate transport startup to internal adapters without implementing MCP application behavior.

#### Scenario: Existing no-argument startup is used
- **WHEN** a caller executes `main.ts` without a process-mode argument
- **THEN** the server starts the local stdio transport with the existing file and environment context fallback behavior

#### Scenario: Stdio mode is selected explicitly
- **WHEN** a caller executes `main.ts stdio`
- **THEN** the server starts the same local stdio transport and behavior as no-argument startup

#### Scenario: Self-hosted HTTP mode is selected
- **WHEN** a caller executes `main.ts serve` with valid hosted runtime configuration
- **THEN** the server starts the self-hosted Deno listener with the configured host and port and retains graceful `SIGINT` and `SIGTERM` shutdown behavior

#### Scenario: Unsupported process mode is supplied
- **WHEN** a caller executes `main.ts` with an unsupported process-mode argument
- **THEN** the process reports valid usage, exits unsuccessfully, and does not start stdio or an HTTP listener

### Requirement: Serverless entrypoint supports both native hosted runtimes
`serverless.ts` SHALL be the only public serverless entrypoint and SHALL support Deno Deploy and Cloudflare Workers through their native invocation models while delegating requests to the shared hosted handler.

#### Scenario: Deno Deploy executes the entrypoint
- **WHEN** Deno Deploy executes `serverless.ts` as the main module
- **THEN** the entrypoint starts the shared hosted request handler through managed `Deno.serve` without reading self-hosted listener settings

#### Scenario: Cloudflare Workers imports the entrypoint
- **WHEN** Cloudflare Workers imports `serverless.ts`
- **THEN** the module exposes a native `fetch(request, env, ctx)` Worker handler and does not start a Deno listener

#### Scenario: Tests import the serverless entrypoint
- **WHEN** a test imports `serverless.ts` without executing it as a Deno main module
- **THEN** the import creates no listener, process, or network side effect

#### Scenario: Hosted request behavior is compared
- **WHEN** equivalent configuration and MCP requests are processed through the Deno Deploy and Cloudflare invocation paths
- **THEN** both paths expose the same authentication, protocol, model-context, telemetry, and error-response behavior

### Requirement: Serverless dependency graph remains process-independent
The `serverless.ts` static dependency graph MUST exclude the stdio transport, process dispatcher, and Node-only APIs so Cloudflare Workers remains deployable without Node compatibility mode.

#### Scenario: Cloudflare Worker is bundled
- **WHEN** Wrangler builds `serverless.ts` with the committed compatibility configuration
- **THEN** the build succeeds without `nodejs_compat` and does not include the SDK stdio transport or a `node:process` dependency

#### Scenario: Process adapters change
- **WHEN** stdio or self-hosted process startup behavior is modified under `src/`
- **THEN** the serverless dependency graph remains isolated from those process-only modules

### Requirement: Deployment definitions use the two-entrypoint contract
All supported invocation and deployment definitions MUST reference `main.ts` or `serverless.ts` directly according to their runtime class. Deno tasks MAY provide aliases but MUST NOT define a third application entrypoint.

#### Scenario: Local stdio is invoked
- **WHEN** Codex configuration or a developer command starts the local stdio server
- **THEN** it invokes `main.ts` in its default or explicit `stdio` mode

#### Scenario: Self-hosted service is invoked
- **WHEN** a local command, container, or system service starts the self-hosted HTTP server
- **THEN** it invokes `main.ts serve`

#### Scenario: Deno Deploy is configured
- **WHEN** the Deno Deploy application configuration is evaluated
- **THEN** its runtime entrypoint is `serverless.ts`

#### Scenario: Cloudflare Workers is configured
- **WHEN** Wrangler evaluates the committed Worker configuration
- **THEN** its main module is `serverless.ts`

#### Scenario: Developer task aliases are used
- **WHEN** a developer invokes a Deno task for stdio or local HTTP operation
- **THEN** the task delegates to the corresponding `main.ts` mode without introducing a separate runtime module

### Requirement: Entrypoint consolidation preserves application behavior
The entrypoint and source-layout migration MUST preserve existing MCP contracts, hosted configuration semantics, security controls, model-context resolution, observability constraints, and supported deployment targets.

#### Scenario: Transport regression suites run after relocation
- **WHEN** unit and integration suites execute through the relocated stdio, self-hosted, Deno Deploy, and Cloudflare compositions
- **THEN** they retain the existing tool, resource, HTTP, authentication, metadata, concurrency, cancellation, and error-response behavior

#### Scenario: Coverage is verified after test relocation
- **WHEN** unit and integration coverage is generated from the relocated test files
- **THEN** the existing line, branch, and function coverage thresholds and raw-profile locations remain satisfied
