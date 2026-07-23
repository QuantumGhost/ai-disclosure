## Context

`CONTRIBUTING.md` now requires closed string-valued domains to use native TypeScript enums, state-dependent data to
exclude invalid combinations, semantically shared literals to have one definition, and declarations to remain
module-local unless another module has a concrete need. Existing syntax-local lint rules enforce broad-type,
assertion, `unknown`, and JSON-boundary restrictions, but they do not prove these higher-level modeling properties.

The current code has several concrete gaps: `ModelContextStatus`, `ProcessMode`, `HostedTelemetryOutcome`, and
`CodexSmokeScenario` are string unions; model-context status schemas are duplicated; MCP tool and Codex metadata
literals appear in multiple modules; and the flat `ModelContext` schema permits combinations such as a `known`
status with a null model. The source-package migration must run first so this change reviews the final module paths
and export surface once rather than repeating edits during relocation.

## Goals / Non-Goals

**Goals:**

- Make every closed string-valued domain use a native enum as its single source of wire values.
- Represent model-context states with a discriminated union that permits only valid field combinations.
- Reuse authoritative schemas and semantically shared protocol constants across runtime, smoke, and tests.
- Reduce exports to declarations with a concrete cross-module caller while retaining package-local testability.
- Preserve every externally observable string value and successful runtime behavior.

**Non-Goals:**

- Moving files or redefining package ownership; `restructure-source-packages` owns that migration.
- Adding a semantic TypeScript compiler plugin or a new lint rule for every contributor guideline.
- Implementing package-private import enforcement; `enforce-package-private-imports` owns that rule.
- Changing model-context meaning, MCP schemas, HTTP routes, authentication, configuration, telemetry fields, or CLI
  syntax.
- Extracting literals solely because their text happens to match without representing the same concept.

## Decisions

### Model each closed string domain with its own native enum

Introduce native string enums for model-context status, process mode, hosted telemetry outcome and method,
Codex smoke scenario, Codex smoke server, and any other closed domain found in the post-migration audit. Boundary
schemas will use `z.nativeEnum(...)`, and internal construction, comparison, switch statements, maps, and tests will
use enum members.

Different concepts will retain different enums even when their current wire values overlap. For example, a Codex
smoke scenario and a model-context status are not the same domain merely because both currently use `known`,
`unknown`, and `unavailable` strings. Reusing one enum for both was rejected because it would couple independent
concepts and make future changes propagate incorrectly.

String-literal unions were considered adequate for compiler exhaustiveness, but they duplicate values in Zod schemas
and conflict with the repository's explicit enum policy.

### Make `ModelContext` a discriminated union

`ModelContextStatus` will define the existing wire values. `ModelContextSchema` will become a discriminated union of
state-specific schemas:

- known context has a non-empty model, a non-empty reasoning level, and no failure reason;
- unknown-reasoning context has a non-empty model, a null reasoning level, and a reason;
- unavailable context has null model and reasoning level values plus a reason.

The parser remains the only place that converts broad Codex representations into this union. Resolvers and MCP
responses propagate the refined type without repeated null checks or assertions. Keeping one flat object with
nullable fields was rejected because callers must remember cross-field invariants that the type does not express.

The output field names and status strings remain unchanged, so valid existing MCP JSON responses are wire-compatible.
The stricter schema intentionally rejects combinations the application never legitimately produces.

### Share semantic definitions through owning public modules

The model-context package will own and export its domain enum and schema. The MCP package will own the tool name,
resource URI, and Codex request-metadata key when those values are required by another package. Smoke and test modules
will import these definitions instead of recreating equivalent `z.enum(...)`, `z.object(...)`, or string literals.

Individual error messages, independent test data, and coincidentally identical strings will remain inline. A global
constants module was rejected because it would erase ownership and create a shallow dependency hub.

### Audit visibility after type migration

After enum and union call sites are updated, each exported declaration will be checked against the final import graph.
Declarations used only within one module will become local. Declarations needed only by package-local tests will live
in an `_` module and may be exported from that module without being re-exported through the package public interface.
Public package modules will expose only concrete cross-package contracts.

This audit follows the type migration because removing an export before consumers move to the authoritative enum or
schema could create unnecessary compatibility wrappers.

### Verify behavior through type-focused and regression tests

Unit tests will first describe accepted and rejected model-context states, enum-backed boundary parsing, and parser
outputs. Existing runtime, smoke, HTTP, telemetry, and process tests will then be migrated to enum members while
continuing to assert the same serialized values. Repository searches will confirm that closed domain unions,
duplicated authoritative schemas, and raw semantic protocol literals have been removed from application code.

No new linter is introduced because semantic domain identity cannot be inferred reliably from syntax alone. The
existing contributor policy and review process remain normative for deciding whether a set is closed or a literal is
semantically shared.

## Risks / Trade-offs

- [Enum migration creates a large mechanical diff] -> Convert one owning domain at a time with focused tests before
  updating dependent packages.
- [A stricter model-context schema rejects previously tolerated invalid fixtures] -> Update fixtures to construct a
  valid state and retain explicit negative tests for impossible combinations.
- [Enums accidentally couple unrelated concepts] -> Define enums by semantic ownership, not by identical text.
- [Centralizing literals creates a generic constants module] -> Keep each definition in the package that owns the
  protocol or domain decision.
- [Visibility cleanup removes a needed test seam] -> Keep package-local test exports in `_` modules without exposing
  them through public entry modules.
- [Concurrent package migration changes target paths] -> Apply this change only after `restructure-source-packages`
  is complete and re-read the final import graph before editing.

## Migration Plan

1. Apply and validate `restructure-source-packages` and use its final public/private module map.
2. Add failing model-context schema and parser tests for every valid and invalid state combination.
3. Introduce model-context enums and discriminated schemas, then migrate MCP and resolver consumers.
4. Convert remaining closed domains package by package and update boundary schemas to `z.nativeEnum(...)`.
5. Replace duplicated semantic schemas and literals with imports from their owning public modules.
6. Audit exports and remove declarations without a concrete external-module caller.
7. Run focused tests, repository searches, full validation, and both coverage checks.
8. Apply `enforce-package-private-imports` against the compliant final module graph.

Rollback restores the previous internal type declarations and fixtures. Because wire values and persisted state do
not change, no external migration or compatibility period is required.

## Open Questions

None. The semantic ownership rule determines whether two equal strings share a definition; textual equality alone
does not.
