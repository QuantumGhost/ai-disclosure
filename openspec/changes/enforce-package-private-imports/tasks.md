## 1. Boundary Rule Fixtures

- [ ] 1.1 Update the lint plugin test helper to accept a fixture filename in addition to source text.
- [ ] 1.2 Add failing fixtures for package-local and cross-package imports of `_`-prefixed modules, including nested
  owner directories.
- [ ] 1.3 Add fixtures for type-only imports, TypeScript import types, named and wildcard re-exports, literal dynamic
  imports, enforced `src/**/*.test.ts` unit tests, excluded `tests/**/*.test.ts` integration tests, and ignored
  external specifiers.

## 2. Deno Lint Enforcement

- [ ] 2.1 Add the cross-platform Deno `@std` path utility mapping required for lexical import resolution.
- [ ] 2.2 Implement private-module classification, owning-directory containment, and root `tests/` tree detection
  without filesystem I/O.
- [ ] 2.3 Implement and register `ai-disclosure/no-cross-package-private-import` for every statically known import and
  re-export syntax covered by the specification, while excluding files beneath the root `tests/` tree.
- [ ] 2.4 Add actionable diagnostics that identify the private target and direct callers toward the owning package or
  its public interface.
- [ ] 2.5 Enable the rule in `deno.jsonc` and correct any existing violations without widening package public APIs.

## 3. Validation

- [ ] 3.1 Run `deno task fmt`, `deno task lint`, and `deno task check`.
- [ ] 3.2 Run `deno task test` and confirm the runtime, deployment, smoke, and package-boundary behavior remains intact.
- [ ] 3.3 Run `deno task coverage:unit` and `deno task coverage:integration` after their corresponding test profiles are
  available, and confirm every configured threshold passes.
