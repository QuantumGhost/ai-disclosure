## Why

The expanded contributor policy requires invalid states to be unrepresentable, closed string domains to use native
TypeScript enums, and semantically shared literals to have one source of truth. The current code passes existing
lint rules but still models several domain states with string unions, duplicates their Zod schemas and protocol
literals, and permits invalid `ModelContext` field combinations.

## What Changes

- Replace closed string-valued domains with native TypeScript enums and derive boundary schemas with
  `z.nativeEnum(...)`.
- Refine `ModelContext` into a discriminated union whose fields represent only valid known, unknown-reasoning, and
  unavailable states.
- Reuse the model-context schema and semantically shared MCP or Codex metadata constants instead of defining parallel
  literals and schemas in runtime, smoke, or test modules.
- Review declarations after the source-package migration and remove exports that have no concrete cross-module caller;
  keep test-only access within package-private modules.
- Update parsers, comparisons, switches, fixtures, and tests to use enum members and state-specific types without type
  assertions or ignore comments.
- Preserve wire values, MCP responses, HTTP behavior, configuration input, telemetry output, smoke behavior, and
  deployment contracts.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `typescript-type-safety`: Extends the repository's type-safety contract to require native enums for closed string
  domains, discriminated unions for state-dependent data, single-source semantic literals, and minimal exports.

## Impact

- Affects model-context, MCP, hosted telemetry, process-mode, smoke, and related test modules after
  `restructure-source-packages` establishes their final paths.
- Changes internal TypeScript types and module exports but preserves all external JSON, environment, command-line,
  telemetry, and MCP wire values.
- Adds no dependency, framework, runtime permission, public entrypoint, or new lint rule.
- Leaves package-private import enforcement to `enforce-package-private-imports` after the codebase is compliant.
