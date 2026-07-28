## Context

Repository-owned expected failures use `neverthrow`, but each failure currently contains only recovery fields such as a shared `kind` discriminator. The value remains explicit and exhaustively handled, yet the original call site is lost by the time a composition boundary projects it into a CLI diagnostic or HTTP response. The hosted HTTP exception boundary also sanitizes unknown exceptions while discarding the original `Error` instead of reporting its stack.

The repository targets Deno and Cloudflare Workers, keeps expected failures package-owned, rejects arbitrary internal `unknown` data, and must not expose diagnostics through public responses or telemetry. Existing response, exit, cleanup, and dependency-failure behavior is already covered by tests and must remain stable.

## Goals / Non-Goals

**Goals:**

- Require every repository-owned result failure to carry one native `Error` captured at the failure origin.
- Preserve the same `Error` identity through propagation and translation so its stack remains the origin stack.
- Support ordered, static, non-sensitive operation labels without introducing a general metadata container.
- Keep structured recovery data in narrow package-owned discriminated unions with domain-appropriate discriminator names.
- Report unknown hosted exceptions at the outer boundary while returning the existing sanitized response.
- Keep the implementation portable and based on the existing `neverthrow` dependency.

**Non-Goals:**

- A global application error union, `Error` subclass hierarchy, Go-style `Is`/`As`/`Unwrap`, or a cause chain.
- Arbitrary structured context, `unknown[]`, unvalidated records, raw third-party failures, request data, credentials, or secrets.
- Automatic context insertion at every function call or preservation of multiple stacks.
- Changes to public HTTP, MCP, CLI, deployment, smoke-test, or telemetry contracts.

## Decisions

### Add one portable result foundation package

`src/result/result.ts` will expose:

```ts
export interface ErrorContext {
	readonly trace: Error;
	readonly context: readonly string[];
}

export type Result<T, E extends ErrorContext> = NeverthrowResult<T, E>;
export type ResultAsync<T, E extends ErrorContext> = NeverthrowResultAsync<T, E>;
```

It will also expose `createErrorContext(trace, context?)` and `appendErrorContext(source, context)`. Result-producing modules will continue using `neverthrow` value constructors but will import the constrained result types from the shared package. This retains the mature result implementation while making the repository's error invariant visible in every signature.

The helpers copy context arrays. `appendErrorContext` returns only `{ trace, context }`, preserves `source.trace` by identity, and appends the new label after existing labels. It never spreads a lower-layer failure, so lower-layer recovery fields cannot leak accidentally into an upper-layer union.

Alternative considered: re-export every `neverthrow` value and type through a wrapper facade. That increases the wrapper surface without strengthening the error invariant, so only the constrained types and context helpers are repository-owned.

### Capture once at the semantic failure origin

Each constructor of an expected failure creates a native `Error` with a static, non-sensitive message. Known foreign failures are translated into a new local trace rather than retaining the foreign exception. Direct propagation of the same failure type keeps the entire failure unchanged.

When a caller crosses an abstraction boundary and creates its own failure variant, it copies only the structured fields that its caller needs and uses `appendErrorContext` to retain the lower trace with one static operation label. Context order is origin-to-boundary. A layer that merely forwards the same owned failure does not add a label.

Alternative considered: create a new `Error` or stack at every layer. That obscures the origin, allocates more data, and requires a cause-chain traversal to reconstruct a path. One trace plus explicit labels preserves both origin and operation path with less mechanism.

### Keep recovery semantics separate from diagnostics

Every failure union intersects its variants with `ErrorContext`. Its native string enum and discriminator remain owned by the operation's package. The migration removes the repository-wide `kind` naming convention and selects domain terms such as `issue` or `rejection`; callers continue switching exhaustively on those fields. Recovery, response selection, and cleanup must never inspect `trace.message`, `trace.stack`, or `context`.

Alternative considered: make `Error` subclasses themselves the discriminated union. That couples callers to concrete classes and merges diagnostic identity with recovery semantics, which makes package boundaries and serialization harder to reason about.

### Report unexpected hosted errors only at the outer boundary

The hosted handler will accept a narrow injectable unexpected-error reporter and default it to `console.error`. When an unknown `Error` reaches the HTTP exception boundary, the reporter receives that same instance before the handler returns the existing sanitized 500 response and telemetry outcome. A non-`Error` thrown value is converted at that terminal boundary into a static native `Error`; the raw value is not logged or retained.

Expected request failures continue through their typed projection and do not generate stack logs for routine invalid client input. Their trace remains available to any composition boundary whose operational policy requires it.

Alternative considered: add traces to the existing telemetry event. That would change the stable telemetry schema and risks exporting internal paths or sensitive exception messages, so diagnostics remain a separate sink.

## Risks / Trade-offs

- [Capturing `Error` allocates stack metadata on every expected failure] → Capture only on failure paths and only once; no success-path allocation is added.
- [Native stack formatting is runtime-specific] → Store the portable `Error` object and treat stack rendering as diagnostic-only; do not parse stack strings or use them for behavior.
- [Tests that compare complete result values become unstable] → Assert the semantic discriminator and fields separately, then assert `trace` type/identity and context ordering explicitly.
- [Static context labels can drift into ad hoc prose] → Restrict them to short operation labels at real abstraction translations and keep structured recovery fields in the owning union.
- [Logging unknown exceptions can disclose internal diagnostics] → Send only the original `Error` to an explicitly internal reporter, preserve sanitized client responses, and keep telemetry unchanged.

## Migration Plan

1. Add failing unit tests for context creation, append ordering, trace identity, and omission of lower-layer recovery fields.
2. Add the portable result package and update the architecture graph and documentation.
3. Migrate each expected-failure union and signature package by package, updating semantic tests to avoid whole-object equality against a native `Error`.
4. Add a hosted-boundary test proving an unknown `Error` reaches the reporter unchanged while the response remains sanitized.
5. Run format, lint, type checking, unit and integration tests, coverage verification, and the Cloudflare bundle regression.

Rollback is source-only: revert the result package, failure fields, and callers together. No stored data, wire format, or deployment state requires migration.

## Open Questions

None.
