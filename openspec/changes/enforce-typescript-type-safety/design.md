## Context

The current TypeScript code contains no explicit `any` or lowercase `object` type declarations, but it has 46 explicit `unknown` type positions, 11 assertions from `unknown` to `Record<string, unknown>` in one smoke test, and 17 `JSON.parse()` or `Response.json()` call sites whose standard-library result type permits unchecked property access. Production boundary code generally validates external values, while tests and smoke utilities are less consistent and several internally constructed values are unnecessarily widened to `unknown`.

`CONTRIBUTING.md` currently defines language, test classification, coverage, and validation requirements but does not define the repository's TypeScript boundary policy. `deno.jsonc` has no lint task or lint configuration. Deno 2.9 provides `no-explicit-any`, `ban-types`, checker-ignore rules, and the repository-local `Deno.lint.Plugin` API, but its built-in rules do not express the full policy for lowercase `object`, unsafe assertions, immediate Zod conversion, or decoded JSON.

The active `consolidate-runtime-entrypoints` change is relocating TypeScript implementation, tests, and smoke utilities under `src/`. This change must target that final layout and avoid creating another root-level TypeScript program file. The implementation must use Deno tooling only, add no runtime dependency, and leave `deno.lock` unchanged.

## Goals / Non-Goals

**Goals:**

- Make the TypeScript type-safety policy explicit for human and AI contributors.
- Enforce the policy through `deno task lint` using Deno built-in rules and a repository-local lint plugin.
- Reject explicit `any`, lowercase `object`, unsafe type assertions, non-null assertions, broad `z.unknown()` schemas, and unchecked JSON decoding.
- Restrict `unknown` to immediate external-input validation and prevent it from becoming an internal model or return contract.
- Refactor current production, test, and smoke code to pass the rules without ignore comments or assertion-based workarounds.
- Preserve all existing runtime and deployment behavior.

**Non-Goals:**

- Replace Deno lint with ESLint, TypeScript compiler plugins, or npm-based source analysis.
- Ban `z.object(...)`, runtime object guards, the business status string `"unknown"`, or `as const` literal preservation.
- Add a general serialization framework or redesign the MCP protocol models.
- Infer external trust from arbitrary file allowlists or permit permanent legacy exceptions.
- Change model-context semantics, HTTP policy, deployment targets, or persisted data.

## Decisions

1. Make `CONTRIBUTING.md` the normative contributor policy.

   Add a TypeScript type-safety section that defines external-system boundaries, prohibited constructs, accepted alternatives, and validation examples. The guide will distinguish the TypeScript `object` keyword from `z.object(...)` and runtime object checks, and distinguish unsafe assertions from `as const`.

   Preferred alternatives will be concrete interfaces and discriminated unions for internal data, Zod schemas for external data, `satisfies` for shape checking, inferred return types for constructed fixtures, and explicit platform interfaces for runtime callbacks.

   A separate style document was rejected because contributors are already required to read `CONTRIBUTING.md`; splitting normative rules would make enforcement easier to miss.

2. Use one Deno-native lint entrypoint.

   Add `deno task lint` backed by `deno lint` and configure the repository-local plugin through `deno.jsonc`. The documented validation order will be formatting, lint, type checking, tests, and coverage when required.

   Built-in rules will cover at least `no-explicit-any`, `no-non-null-assertion`, `ban-ts-comment`, `ban-untagged-ignore`, and `ban-unused-ignore`. Recommended Deno rules remain enabled. The local plugin will live under the final `src/tooling/lint/` layout established by `consolidate-runtime-entrypoints`, so it does not expand the public root entrypoint surface.

   ESLint and `npm:typescript` were rejected because they add a second toolchain, dependency and lockfile churn, and overlapping configuration to a Deno-native repository.

3. Implement focused repository-local lint rules.

   The plugin will expose small independent rules with direct diagnostics:

   - `ai-disclosure/no-object-type`: reports `TSObjectKeyword`; Deno's `ban-types` continues to cover boxed or ambiguous built-in types.
   - `ai-disclosure/no-unsafe-type-assertion`: reports `TSAsExpression` except a const assertion and reports angle-bracket assertions. `no-non-null-assertion` covers postfix non-null assertions.
   - `ai-disclosure/no-unvalidated-unknown`: reports `unknown` in return types, model properties, reusable aliases, exported contracts, assertions, and generic containers unless the containing external-input binding is immediately consumed by a specific Zod schema. It also reports `z.unknown()` because that schema does not produce a more specific structure.
   - `ai-disclosure/require-validated-json`: reports `JSON.parse()` and `Response.json()` results unless they are directly consumed by a specific schema's `parse` or `safeParse` call before field access or propagation.
   - `ai-disclosure/no-type-safety-ignore`: reports ignore comments that target the built-in or custom type-safety rules.

   The rules will be syntax-local and deterministic. For the immediate-validation check, the plugin will recognize established schema bindings named with the `Schema` suffix and require the first value-consuming reference to be a `parse` or `safeParse` call. The rule will not attempt whole-program trust or dataflow inference; code that is too indirect to prove locally must be simplified or split into a boundary parser.

   A single broad rule was rejected because independent diagnostics and tests make policy changes easier to review and reduce false-positive debugging cost.

4. Convert external data once and keep internal contracts concrete.

   Boundary schemas will parse and project only required fields. A schema using `passthrough()` may accept protocol or platform extensions only when a transform or explicit projection immediately discards unrelated fields before the value enters internal logic. `z.unknown()` and exported `Record<string, unknown>` aliases will not be used as long-lived representations.

   JSON decoders will use forms equivalent to `ResponseSchema.parse(await response.json())` or `InputSchema.safeParse(JSON.parse(text))`. Syntax errors may still be handled with `try`/`catch`, but the decoded value cannot be read or passed elsewhere before schema validation.

   Opaque control-plane values that do not represent application data will be normalized instead of carried as `unknown`. For example, abort reasons will become a concrete local error value, Cloudflare execution context will use a minimal structural interface, and JSON response helpers will accept concrete response shapes rather than arbitrary values.

5. Remove assertion pressure instead of relocating it.

   Smoke rewrite tests will validate rewritten values with test schemas rather than cast them to open records. HTTP and process integration tests will parse response bodies and reports with explicit schemas before assertions. Helpers that construct JSON-RPC fixtures will retain inferred or named concrete types.

   The production Codex smoke parser will make the server-name schema precise so membership checks do not require an assertion. MCP metadata code will use the SDK's concrete metadata type where possible and keep Zod parsing at the adapter boundary.

   Test-only type assertions were not granted an exception because they can make the test validate a shape different from the actual protocol and weaken refactoring feedback.

6. Test the policy as code.

   Unit tests will call `Deno.lint.runPlugin` with in-memory accepted and rejected TypeScript fixtures. Each custom rule will cover positive cases, negative cases, nested syntax, and allowed constructs such as `as const`, `z.object(...)`, runtime object guards, and schema-validated external input. These tests perform no I/O and belong to the unit suite.

   Existing behavior tests will be updated only where parsing or fixture types change. The final repository lint invocation is itself the configuration integration check; runtime regression suites continue to verify MCP and deployment behavior.

## Risks / Trade-offs

- [The Deno lint plugin API is experimental] -> Keep the plugin small, test it through `Deno.lint.runPlugin`, and treat the repository's supported Deno version as part of the development toolchain contract.
- [Syntax-local validation can produce false positives for indirect parsing] -> Require simple boundary functions where parsing is intentionally visible; do not add file allowlists or suppression comments.
- [Schema suffix recognition is a naming convention rather than type-aware proof] -> Document the convention, validate representative bypass attempts, and keep Zod parsing expressions local to the external value.
- [Valid protocol extensions may be rejected] -> Permit Zod passthrough only at the external schema and immediately project the parsed result to the fields the application owns.
- [Additional parsing in tests and smoke utilities adds code] -> Reuse focused schemas or helpers within the relevant module while avoiding a general-purpose weakly typed JSON abstraction.
- [The change conflicts with entrypoint relocation] -> Complete or synchronize with `consolidate-runtime-entrypoints` before finalizing paths and Deno task targets.
- [Enabling lint before cleanup blocks incremental work] -> Add and test the plugin first, migrate violations by category, then enable the repository-wide task once the tree is clean.

## Migration Plan

1. Reconcile the implementation branch with the final file layout from `consolidate-runtime-entrypoints`.
2. Add the contributor policy, local lint plugin, in-memory plugin unit tests, and Deno lint configuration without enabling repository-wide enforcement yet.
3. Replace unsafe assertions and unchecked JSON traversal in tests and smoke utilities with schemas and concrete fixture types.
4. Refactor production boundary types, metadata parsing, hosted bindings, JSON response helpers, abort handling, and platform context types to satisfy the external-boundary policy.
5. Enable `deno task lint`, add it to the documented validation workflow, and run the complete Deno validation and coverage commands.
6. Confirm that the implementation introduces no dependency or `deno.lock` change and that runtime and deployment behavior remains unchanged.

Rollback is source-only: disable the custom plugin and lint task, restore the previous boundary signatures, and revert the contributor-policy section. No data, protocol, or deployment migration is required.

## Open Questions

None. The Deno-native enforcement model, allowed `as const` exception, and immediate Zod boundary policy are established by this change.
