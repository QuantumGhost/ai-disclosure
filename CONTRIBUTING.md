# Contributing

These guidelines apply to human and AI contributors. Read them before changing the repository.

## Development workflow

Use the OpenSpec workflow in `openspec/` to plan and manage changes.

## Language

Write all documentation and code comments in English.

## Platform portability and dependencies

The repository targets both Deno and Cloudflare Workers. Prefer portable platform capabilities in the following
order:

1. Web Platform APIs available in every target runtime.
2. Deno `@std` modules that work across the target runtimes without Deno-specific globals or permissions.
3. Mature, focused third-party libraries that support every applicable target runtime.
4. Repository-local implementations only when the preceding options do not meet the requirements.

Keep unavoidable runtime-specific code in explicit adapters or tooling so it does not propagate into shared
application logic or incompatible deployment bundles.

Before building generic infrastructure or implementing externally defined standards, evaluate established Web
Standards, `@std` modules, and mature third-party packages. This is especially important when correctness depends
on protocol compliance, edge-case-heavy parsing, runtime interoperability, or broadly reusable tooling. Do not
hand-roll such components merely to avoid a dependency; compare runtime compatibility, maintenance, security, API
stability, and bundle or execution cost.

Adding a framework requires explicit user approval. Treat a dependency as a framework when it owns the
application's primary control flow rather than being called by repository code.

## Visibility and module boundaries

- Keep types, functions, classes, and constants module-local by default. Export a declaration only when another
  file has a concrete need to import it.
- Distinguish a module export from the package's public API. Deno unit tests live in separate modules, so
  declarations may be exported for package-local testing without becoming public. Keep such exports in `_`-prefixed
  modules when practical, and do not expose them through the package's public interface.
- Treat each package directory as a visibility boundary. Prefix modules intended only for use within their owning
  package with `_` (for example, `_parser.ts`). Code outside the package must not import or re-export these
  modules. An integration test may import private modules only from the package it directly tests. This exception
  does not make those modules part of the package's public interface.

## TypeScript type safety

Use the type system to make invalid states unrepresentable. Parsing must refine the type: consume a less-structured
input and return a more precise type that preserves the invariants established during parsing. A function that
merely returns a boolean, throws, or otherwise leaves the caller with the original type performs validation rather
than parsing.

Keep external data at the repository boundary and convert it to a concrete internal structure before propagation.
An external boundary includes HTTP and MCP input, decoded JSON, runtime bindings, environment or platform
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
  single source of truth for wire values; do not duplicate the domain with string-literal unions or
  `z.enum([...])`.
- At external boundaries, parse strings with a schema derived from the enum, such as `z.nativeEnum(AuthMode)`.
  Propagate, construct, compare, and switch on enum members such as `AuthMode.Jwt` in internal code instead of raw
  string literals.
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
  concrete Zod `parse` or `safeParse` call, and only the schema output may enter application, smoke, or test logic.
- Name concrete boundary schemas with the `Schema` suffix so the repository lint rules can recognize immediate
  validation. Do not use `z.unknown()` or propagate `Record<string, unknown>` as an internal model.
- Validate every `JSON.parse()` and `Response.json()` result with a specific schema before property access or
  cross-function propagation. Keep repository-owned JSON-RPC fixtures inferred or give them a concrete named type.
- Do not suppress these rules with Deno lint-ignore or TypeScript checker-ignore comments. Fix the boundary or type
  model instead.

## Explicit error handling

Use the constrained `Result` or `ResultAsync` aliases from `src/result/result.ts` when repository-owned code
reports an expected failure: supported invalid input or an anticipated operational condition for which the caller
has defined recovery, presentation, cleanup, or exit behavior. The aliases use `neverthrow` and require every
failure type to extend `ErrorContext`. Consume every result explicitly before its successful value enters
downstream application logic. Production code must not use unsafe unwrap helpers.

Create one native `Error` with a static, non-sensitive message at the semantic failure origin. Initialize it with
`createErrorContext`; do not use its message or stack for recovery behavior. Direct propagation of the same owned
failure must preserve the failure unchanged. When translating a lower-layer failure into a package-owned failure,
use `appendErrorContext` to preserve the same trace and append one static operation label. Explicitly construct the
upper-layer recovery fields: never spread a lower-layer failure into the new variant. Context labels must not
contain external input, credentials, identifiers, or secrets.

Keep each failure type in the package that owns the operation. Use a native TypeScript string enum as its closed
discriminator and a discriminated union when variants carry different details. Choose a discriminator name that
expresses the owning domain; do not impose a repository-wide `kind` field. Error values may contain only
`ErrorContext` and the structured, non-sensitive fields required by the caller. Do not introduce a global
application error union, use a bare `Error` as the result error type, or retain raw third-party errors, arbitrary
causes, secrets, or unvalidated input in a failure value.

Adapt foreign exceptions at the boundary that invokes the dependency:

- Map only documented expected failures, such as a Zod parse failure, JSON `SyntaxError`, recognized JOSE
  credential rejection, or an abort condition with defined application semantics. Create a safe local origin trace;
  do not retain the foreign exception.
- Rethrow unknown exceptions and preserve unknown promise rejections so the outer process or HTTP exception
  boundary can report their original `Error` internally and handle them as unexpected failures.
- Use catch-all helpers such as `ResultAsync.fromPromise` only when every rejection from that specific operation is
  intentionally represented by the same expected failure.

Composition boundaries must match results exhaustively and project them once into diagnostics, exits, responses,
telemetry, and cleanup. Keep an outer exception boundary for defects, violated invariants, and unknown dependency
failures. Terminal smoke assertions may throw when their only recovery behavior is to terminate the command.

Tests must cover every success and failure variant, trace and context behavior, exact external projections, and
representative unknown exceptions that prove they remain exceptional and reach the outer reporter unchanged.
Preserve cleanup behavior on both result and exception paths.

## Testing

A test that performs no I/O is a unit test. Reading environment variables does not count as I/O for this
classification. Any test that performs other I/O, including file system, process, network, or database access, is
an integration test.

Keep unit tests colocated with the source package they exercise under `src/`. Place every integration test under
the root `tests/` directory and use the regular `*.test.ts` filename convention without an `integration` marker.
When an integration test primarily exercises one source module, mirror that module's source path beneath `tests/`.
Place entrypoint, deployment, packaging, and other cross-cutting integration tests in a semantically named
directory beneath `tests/`.

- Unit test coverage must be at least 90%.
- Integration test coverage must be at least 80%.

Coverage thresholds apply to line, branch, and function coverage. Store the raw coverage profiles in
`coverage/unit/` and `coverage/integration/`, then verify them with:

```bash
deno task coverage:unit
deno task coverage:integration
```

## Validation

Use Deno and run the relevant checks before submitting changes:

```bash
deno task fmt
deno task lint
deno task check
deno task test
deno task coverage:unit
deno task coverage:integration
```

Add or update tests when behavior changes. Run the applicable coverage tasks after their corresponding test suites
have produced raw profiles.
