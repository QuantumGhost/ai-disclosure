## Context

`CONTRIBUTING.md` defines `_`-prefixed modules as package-private and distinguishes module exports from the package's
public API. The repository already runs a Deno-native lint plugin over `main.ts`, `serverless.ts`, and `src/`, but the
plugin currently enforces only TypeScript boundary safety. Nothing prevents code outside an owning package from
importing or re-exporting a private module.

Deno 2.9 lint plugins receive the linted filename and expose visitors for imports, exports, import types, and dynamic
imports. This is sufficient for direct, syntax-local boundary checks without adding ESLint or a Node-oriented module
graph tool. The rule must remain deterministic, perform no filesystem I/O, and preserve the repository's Deno and
Cloudflare Workers runtime behavior.

## Goals / Non-Goals

**Goals:**

- Enforce the documented `_` package-private module convention through `deno task lint`.
- Cover value imports, type-only imports, re-exports, TypeScript import types, and literal dynamic imports.
- Allow package-local production code and colocated tests to import their own private modules.
- Prevent package-private modules from becoming public through cross-package imports or re-exports.
- Test the rule with in-memory fixtures through `Deno.lint.runPlugin`.

**Non-Goals:**

- Define or enforce an allowed dependency matrix between public packages.
- Detect circular, transitive, unused, or entrypoint-unreachable dependencies.
- Resolve internal aliases through the Deno import map or inspect non-literal dynamic imports.
- Rename current modules, reorganize packages, or change application runtime behavior.
- Add ESLint, dependency-cruiser, madge, or another lint toolchain.

## Decisions

1. Enforce private imports with a syntax-local Deno lint rule.

   Add `ai-disclosure/no-cross-package-private-import` to the existing repository-local plugin. The rule will inspect
   `ImportDeclaration`, sourced `ExportNamedDeclaration`, `ExportAllDeclaration`, `TSImportType`, and
   `ImportExpression` nodes whose source is a string literal.

   Extending the current plugin keeps one lint entrypoint, one diagnostic format, and one unit-test harness. A separate
   graph command was rejected for this scope because direct private-import violations are visible in each source file
   and do not require transitive analysis.

2. Derive ownership from the private module's containing directory.

   A local module is package-private when its filename begins with `_`. Its owning package is the directory containing
   that module, and any importer within that directory tree is package-local. An importer outside that tree violates
   the boundary.

   This lexical rule is intentionally local: `src/hosted/_parser.ts` is private to `src/hosted/`, while
   `src/hosted/auth/_claims.ts` is private to `src/hosted/auth/`. It avoids a global package registry and makes nested
   boundaries stricter without introducing a dependency matrix.

3. Make test access follow the same ownership rule.

   Unit and integration tests located within the owning package may import its private modules. Integration tests do
   not receive a blanket bypass for unrelated packages; a test that needs private access must be colocated within the
   package it directly tests. Cross-package integration behavior must use public modules.

   An explicit test exception table was rejected because it would duplicate package ownership knowledge and create a
   growing allowlist.

4. Check every syntax that can expose a statically known private module.

   The same boundary decision applies to value imports, `import type`, `export ... from`, `export * from`, TypeScript
   `import("...")` types, and `import("...")` expressions with literal sources. Re-exports are checked even when no
   local binding is created because they can leak a private module through a public file.

   Non-literal dynamic imports are excluded because their targets cannot be resolved syntax-locally. Introducing a
   separate prohibition for dynamic local specifiers can be considered later if the repository begins using them.

5. Resolve only local relative specifiers.

   Use the lint context filename and cross-platform path utilities from Deno `@std` to normalize a relative source
   against its importer. Bare specifiers, `npm:`, `jsr:`, and HTTP(S) specifiers are not package-private repository
   paths and are ignored by this rule.

   Import-map resolution was rejected for this rule because it would require shared resolver configuration or graph
   analysis. Repository-owned modules currently use relative specifiers, so the limitation does not weaken current
   enforcement.

6. Keep diagnostics and tests rule-specific.

   The diagnostic will identify the imported private module and its owning directory, then direct the contributor to
   use a public module or move package-local code into the owner. The plugin test helper will accept a fixture filename
   so accepted and rejected imports can be tested without filesystem, process, network, or database I/O.

## Risks / Trade-offs

- [A directory is treated as the package boundary even without package metadata] -> Document the lexical ownership
  rule and keep package dependency matrices outside this change.
- [A private module imported through an internal import-map alias is not recognized] -> Continue using relative paths
  for repository-owned modules; add resolved-graph enforcement only if aliases are introduced.
- [Non-literal dynamic imports can bypass syntax-local target inspection] -> Keep them outside the current scope and
  add a dedicated rule if runtime-selected local modules become necessary.
- [Renaming a file with `_` immediately tightens its accessible scope] -> Report a direct lint diagnostic and require
  callers to use the package's public interface.
- [The Deno lint plugin API is experimental] -> Keep the rule small and cover every supported syntax with
  `Deno.lint.runPlugin` unit fixtures.

## Migration Plan

1. Add cross-platform path support for the lint plugin and implement private-module path classification.
2. Add the rule and focused in-memory fixtures for imports, type imports, re-exports, import types, dynamic imports,
   nested ownership, and colocated tests.
3. Enable the rule in `deno.jsonc` and correct any existing violations without changing public runtime behavior.
4. Run the repository formatting, lint, type-checking, unit-test, integration-test, and coverage workflows.

Rollback is source-only: disable the rule and remove its helper and fixtures. No protocol, persistence, deployment, or
runtime migration is required.

## Open Questions

None. Public package dependency relationships remain intentionally deferred to a separate change.
