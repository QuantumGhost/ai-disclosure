## 1. Post-Architecture Compliance Inventory

- [ ] 1.1 Re-read the final package graph from `restructure-source-packages` and inventory closed string domains,
  state-dependent models, duplicated semantic schemas or literals, and exports without an external-module caller.
- [ ] 1.2 Add failing model-context unit tests for each valid state and for invalid discriminator, model,
  reasoning-level, and reason combinations before changing the domain model.

## 2. Model-Context Domain Refinement

- [ ] 2.1 Introduce the native `ModelContextStatus` string enum and derive the boundary status schema from it with
  `z.nativeEnum(...)`.
- [ ] 2.2 Replace the flat model-context object with known, unknown-reasoning, and unavailable schemas combined as a
  discriminated union.
- [ ] 2.3 Update Codex context and request-metadata parsers plus local and hosted resolvers to construct only
  state-specific model-context values.
- [ ] 2.4 Update MCP response, hosted telemetry, smoke, and model-context tests to narrow the discriminated union and
  continue asserting the existing serialized field names and values.

## 3. Remaining Closed Domains

- [ ] 3.1 Convert process-mode values and parsing to a native enum while preserving the default, explicit modes,
  usage text, and failure behavior.
- [ ] 3.2 Convert hosted telemetry outcomes and normalized method categories to native enums and migrate handler,
  sink, and telemetry tests to enum members.
- [ ] 3.3 Convert Codex smoke scenarios and server identifiers to separate native enums, derive their Zod schemas from
  the enums, and preserve generated Codex configuration and report keys.
- [ ] 3.4 Audit the remaining post-migration TypeScript tree and convert any additional closed string-valued domain to
  its own native enum without conflating independently meaningful domains.

## 4. Semantic Definition Ownership

- [ ] 4.1 Make the model-context package's enum and discriminated schema authoritative and replace parallel schemas
  in smoke, runtime, and test modules with imports from its public interface.
- [ ] 4.2 Make the MCP package authoritative for the tool name, resource URI, and Codex request-metadata key wherever
  those values have cross-package consumers.
- [ ] 4.3 Replace duplicated raw semantic literals with owning constants or enum members while leaving incidental and
  independently meaningful literals inline.

## 5. Visibility Audit

- [ ] 5.1 Remove exports from declarations used only within their defining module after all enum and schema consumers
  have migrated.
- [ ] 5.2 Keep declarations needed only by package-local unit tests in `_` modules and verify that public package entry
  modules do not re-export them.
- [ ] 5.3 Verify every remaining public package export has a concrete root-entrypoint, cross-package, tooling, or
  integration-test caller and does not expose an implementation detail for convenience.

## 6. Validation

- [ ] 6.1 Run focused model-context, process, hosted telemetry, smoke, and MCP unit tests throughout the migration.
- [ ] 6.2 Search the committed TypeScript tree for closed string unions, duplicated authoritative schemas, and raw
  semantic protocol literals, then review each remaining match against the contributor policy.
- [ ] 6.3 Run formatting, lint, type checking, and the complete unit and integration suites.
- [ ] 6.4 Run unit and integration coverage verification and confirm the existing line, branch, and function
  thresholds remain satisfied.
