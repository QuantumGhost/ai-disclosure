## MODIFIED Requirements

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
