# Contributing

These guidelines apply to human and AI contributors. Read them before changing the repository.

## Development workflow

Use the OpenSpec workflow in `openspec/` to plan and manage changes.

## Toolchain

The repository targets Node.js >= 22.19 and is developed with the versions pinned in `package.json` and
`pnpm-lock.yaml`.

- **pnpm 12.9.0** is the only package manager. Install with `pnpm install --frozen-lockfile` and never edit the
  lockfile by hand.
- **TypeScript 5.9** compiles every check; `tsconfig.json` enables `strict`, `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, and `module: nodenext`.
- **Biome 2.6** owns formatting and the standard lint rule set. `biome.json` covers `src`, `tests`, `scripts`, and
  the plugin manifests.
- **Vitest 5.1** with the `@vitest/coverage-v8` provider owns both test projects.
- **esbuild 0.28** produces the three committed distribution bundles.
- **`tsx` 4.23** is the single TypeScript loader for repository tooling. `scripts/build.ts`,
  `scripts/check/architecture.ts`, and `src/eval/run.ts` run through `tsx` directly, so `pnpm run lint`,
  `pnpm run build`, and `pnpm run eval:disclosure` need no preceding compilation step.

Node's native type stripping is **not** an option here: the repository mandates native TypeScript string enums for
closed domain sets, and enums are non-erasable syntax under `--experimental-strip-types`. `tsx` therefore stays a
pinned devDependency, is never imported by a bundle, and never reaches a distribution artifact.

## Dependencies and platform scope

The repository ships to Node.js and runs inside three coding-agent harnesses. Prefer platform capabilities in this
order:

1. Node.js built-in modules and Web Platform APIs.
2. Mature, focused third-party libraries that support every applicable target.
3. Repository-local implementations only when the preceding options do not meet the requirements.

Keep unavoidable runtime-specific code in explicit adapters or tooling so it does not propagate into shared
application logic. Before building generic infrastructure or implementing externally defined standards, evaluate
established packages and standards. Do not hand-roll such components merely to avoid a dependency; compare runtime
compatibility, maintenance, security, API stability, and bundle cost.

Adding a framework requires explicit user approval. Treat a dependency as a framework when it owns the
application's primary control flow rather than being called by repository code. The three harness entry modules are
plain modules registered by the harness, not an application runtime the repository owns.

Every installable artifact is a committed, self-contained ESM bundle with zero runtime package dependencies. A new
runtime dependency must not appear in a committed bundle; `pnpm run check:bundles` fails when a bundle carries a
non-`node:` import.

## Visibility and module boundaries

- Keep types, functions, classes, and constants module-local by default. Export a declaration only when another
  file has a concrete need to import it.
- Distinguish a module export from the package's public API. Unit tests live in separate modules, so declarations
  may be exported for package-local testing without becoming public. Keep such exports in `_`-prefixed modules when
  practical, and do not expose them through the package's public interface.
- Treat each package directory as a visibility boundary. Prefix modules intended only for use within their owning
  package with `_` (for example, `_input.ts`). Code outside the package must not import or re-export these modules.
  An integration test may import private modules only from the package it directly tests. This exception does not
  make those modules part of the package's public interface.
- Respect the dependency direction: `src/result` depends on nothing local, `src/core` depends only on `src/result`,
  `src/adapters` may depend on both, and `src/eval` and `scripts` may depend on any production package. Nothing
  production may depend on `src/eval` or on the tooling tree.
- `src/result/` and `src/core/` must stay pure: no `node:` built-in, no filesystem, process, or environment access.
  The adapter tree owns every external effect.

## TypeScript type safety

Use the type system to make invalid states unrepresentable. Parsing must refine the type: consume a less-structured
input and return a more precise type that preserves the invariants established during parsing. A function that
merely returns a boolean, throws, or otherwise leaves the caller with the original type performs validation rather
than parsing.

Keep external data at the repository boundary and convert it to a concrete internal structure before propagation.
An external boundary includes hook stdin, decoded JSON, subprocess output, runtime bindings, environment or platform
callbacks, third-party SDK values, and fixture-controlled text that is parsed at runtime.

- Model mutually exclusive or state-dependent data with discriminated unions or separate types. Do not represent
  invariants with unrelated booleans, sentinel values, or collections of optional properties that permit invalid
  combinations.
- Parse, normalize, and project external input once at the boundary. A boundary parser must return a concrete
  internal type or a typed failure; it must not return the original broad value with evidence that callers must
  remember or require downstream callers to repeat validation.
- Give constrained domain values dedicated schemas, constructors, or types whose outputs preserve the established
  invariants. Once constructed, internal code may rely on those invariants instead of repeatedly checking the
  underlying representation.
- Keep function signatures state-specific. Accept the narrowest valid input and return types that represent only
  possible outcomes. Avoid `Partial<T>` and broad containers when they make invalid intermediate states
  representable.
- Represent closed sets of string-valued domain states with native TypeScript string enums. Make the enum the
  single source of truth for wire values; do not duplicate the domain with string-literal unions or `z.enum([...])`.
- At external boundaries, parse strings with a schema derived from the enum, such as `z.enum(ModelContextState)`.
  Propagate, construct, compare, and switch on enum members such as `ModelContextState.Known` in internal code
  instead of raw string literals.
- Do not repeat semantically meaningful literals. If multiple occurrences represent the same concept and are
  expected to change together, give the value a single named definition and reuse it. Use an enum member for a
  closed domain and a named constant for an individual value.
- Do not extract literals merely because their text is identical. Incidental or independently meaningful values may
  remain inline; the criterion is shared semantics, not textual duplication.
- Do not use explicit `any` or the lowercase TypeScript `object` type. This restriction does not apply to
  `z.object(...)` or runtime checks such as `typeof value === "object"`.
- Do not use `as Type`, angle-bracket assertions, or non-null assertions to override inferred types. Use runtime
  validation, control-flow narrowing, `satisfies`, discriminated unions, or explicit typed construction instead.
- `as const` is allowed when it only preserves literal information.
- Use `unknown` only for a value entering directly from an external system. Its first semantic use must be a
  concrete Zod `parse` or `safeParse` call, and only the schema output may enter application, or test logic.
- Name concrete boundary schemas with the `Schema` suffix so the architecture gate can recognize immediate
  validation. Do not use `z.unknown()` or propagate `Record<string, unknown>` as an internal model.
- Validate every `JSON.parse()` and decoded response or subprocess payload with a specific schema before property
  access or cross-function propagation.
- Do not suppress these rules with lint-ignore or compiler-suppression comments. Fix the boundary or type model
  instead.

### What owns which rule

The split between Biome and the architecture gate is exhaustive and non-overlapping:

- **Biome** owns formatting, `noExplicitAny`, `noNonNullAssertion`, `noTsIgnore` (which rejects `@ts-ignore`), and
  import organization.
- **`scripts/check/architecture.ts`** owns every rule that needs the importing file's location, an enclosing
  expression, or a type relation: `_`-prefixed module privacy across value imports, `import type`, named
  re-exports, `export *`, and literal dynamic imports; the package dependency direction; core and result I/O
  purity; the lowercase `object` type; `as Type` and angle-bracket assertions (while permitting `as const`);
  `@ts-expect-error` and every `biome-ignore` directive; `unknown` only where its first semantic use is a schema
  parse; the `z.unknown()` ban; and immediate validation of `JSON.parse()` results.

`pnpm run lint` runs Biome first and then the gate through `tsx`. The gate reads already-checked-in sources only and
reports one diagnostic per violation with a file and a line.

## Explicit error handling

Use the constrained `Result` or `ResultAsync` aliases from `src/result/result.ts` when repository-owned code
reports an expected failure: supported invalid input or an anticipated operational condition for which the caller
has defined recovery, presentation, cleanup, or exit behavior. The aliases use `neverthrow` and require every
failure type to extend `ErrorContext`. Consume every result explicitly before its successful value enters
downstream application logic. Production code must not use unsafe unwrap helpers.

Create one native `Error` with a static, non-sensitive message at the semantic failure origin. Initialize it with
`createErrorContext`; do not use its message or stack for recovery behavior. Direct propagation of the same owned
failure must preserve the failure unchanged. When translating a lower-layer failure into a package-owned failure,
construct the new variant explicitly and keep the original trace by identity; the repository keeps no shared helper
that would copy a lower-layer failure's fields across a boundary. Never spread a lower-layer failure into the new
variant. Context labels must not contain external input, credentials, identifiers, or secrets.

Keep each failure type in the package that owns the operation. Use a native TypeScript string enum as its closed
discriminator and a discriminated union when variants carry different details. Choose a discriminator name that
expresses the owning domain; do not impose a repository-wide `kind` field. Error values may contain only
`ErrorContext` and the structured, non-sensitive fields required by the caller. Do not introduce a global
application error union, use a bare `Error` as the result error type, or retain raw third-party errors, arbitrary
causes, secrets, or unvalidated input in a failure value.

Adapt foreign exceptions at the boundary that invokes the dependency:

- Map only documented expected failures, such as a Zod parse failure, JSON `SyntaxError`, or a recognized
  filesystem condition with a defined hook outcome. Create a safe local origin trace; do not retain the foreign
  exception.
- Rethrow unknown exceptions and preserve unknown promise rejections so the outer process boundary can report their
  original `Error` and handle them as unexpected failures.
- Use catch-all helpers such as `ResultAsync.fromPromise` only when every rejection from that specific operation is
  intentionally represented by the same expected failure.

Composition boundaries must match results exhaustively and project them once into diagnostics, exits, responses,
and cleanup. Keep an outer exception boundary for defects, violated invariants, and unknown dependency failures.
Terminal smoke assertions may throw when their only recovery behavior is to terminate the command.

### Hook failure stages

Hook failures are classified by the stage that produced them, because the two stages have different safe outputs:

- An **input or payload boundary failure** (undecodable stdin JSON, a decoded payload that is not an object, or an
  invalid or unregistered event) writes `{}` on stdout and exits `0`. Nothing downstream can be trusted.
- A **dedupe or state failure** (a rejected session identifier after the model context parsed, or a corrupt,
  unreadable, or unwritable state file) skips persistence, writes one static sanitized diagnostic line on stderr, and
  still emits the rendered injection block before exiting `0`. Suppressing authoritative context for a bookkeeping
  problem is worse than the missing state.
- An **unknown exception** reaching the process edge keeps stdout exactly `{}`, exits `0`, and reports the original
  `Error` message and stack on stderr. A disclosure aid must never break the user's session.

stdout carries only the harness envelope; every diagnostic goes to stderr. A diagnostic must never contain stdin
payloads, credentials, identifiers, or any other external input.

Tests must cover every success and failure variant, trace and context behavior, exact external projections, and
representative unknown exceptions that prove they remain exceptional and reach the outer reporter unchanged.
Preserve cleanup behavior on both result and exception paths.

## Testing

A test that performs no I/O is a unit test. Reading environment variables does not count as I/O for this
classification. Any test that performs other I/O, including file system, process, network, or database access, is
an integration test.

Keep unit tests colocated with the source package or repository script they exercise as `*.test.ts` files: both the
package trees under `src/` and the tooling modules under `scripts/` are discovered by the unit project. Place every
integration test under the root `tests/` directory and use the regular `*.test.ts` filename convention without an
`integration` marker. When an integration test primarily exercises one source module, mirror that module's source
path beneath `tests/`. Place entrypoint, packaging, distribution, and other cross-cutting integration tests in a
semantically named directory beneath `tests/`.

- Unit test coverage must be at least 90% for lines, branches, and functions.
- Integration test coverage must be at least 80% for lines, branches, and functions.

The two projects keep separate coverage profiles:

- `pnpm run coverage:unit` runs the unit project with the `@vitest/coverage-v8` provider, writes the raw V8 profile
  to `coverage/unit/`, and enforces 90% over `src/` and `scripts/`.
- `pnpm run coverage:integration` runs the integration project, writes `coverage/integration/`, and enforces 80%
  over the runtime and tooling modules the integration suite exercises in-process.

The unit project measures I/O-free modules. Modules that exist only to touch external state — the filesystem dedupe
store, the hook process edges, the adapter CLI entry modules, and the bundle build/sync/freshness runners — are
verified by the integration project and by black-box execution of the committed bundles instead of being counted as
unexercised unit branches. Those exclusions are declared next to the thresholds in `vitest.unit.config.ts` and
`vitest.integration.config.ts`; add a new module to the appropriate list only when it genuinely cannot be exercised
by that project.

The live harness evaluation runners need credentials and network access, stay out of `pnpm test`, and are excluded
from both thresholds.

## Plugin distribution

- `skills/ai-disclosure/SKILL.md` is the only hand-edited policy. Run `pnpm run sync:skills` to copy it into
  `plugins/codex/skills/ai-disclosure/` and `plugins/antigravity/skills/ai-disclosure/`. Never edit a copy.
- `plugins/codex/` keeps `.codex-plugin/plugin.json`, `hooks/hooks.json`, `hooks/hook.mjs`, and the generated
  policy copy. `plugins/antigravity/` keeps `plugin.json`, `hooks.json`, `hook.mjs`, and its generated copy at the
  plugin root. `plugins/pi/` contains only the committed extension bundle, declared through the root `package.json`
  `pi` field.
- After changing an adapter, run `pnpm run build` and commit the regenerated bundles. `pnpm run check:bundles`
  rebuilds into `temp/bundles/` and fails when a committed bundle or a policy copy drifted.

## Validation

Run the relevant checks before submitting changes:

```bash
pnpm run format:check
pnpm run lint
pnpm run check
pnpm run test
pnpm run coverage:unit
pnpm run coverage:integration
pnpm run check:bundles
```

`pnpm run lint` includes the architecture gate, and `pnpm run check:bundles` runs `scripts/build.ts --check`: it
rebuilds into `temp/bundles/` and also verifies skill byte-equality, so the mutating `pnpm run sync:skills` is never
part of CI. `.npmrc` sets `engine-strict=true`, so an unsupported Node.js version fails `pnpm install`; CI pins the
same baseline in its `setup-node` step instead of running a separate engine check. Run `pnpm run deps:audit` (a thin
`pnpm outdated` wrapper) when reviewing dependency upgrades; it never touches the manifest or the lockfile.

Add or update tests when behavior changes. Run the applicable coverage tasks after their corresponding test suites
have produced raw profiles.
