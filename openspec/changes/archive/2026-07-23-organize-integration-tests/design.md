## Context

The repository currently stores six `*.integration_test.ts` files under `src/`. One directly exercises
`src/context.ts` with filesystem I/O, while the others verify process entrypoints, serverless import behavior,
deployment manifests, and Cloudflare bundling across multiple modules. The Deno tasks enumerate integration-test
files explicitly, grant the suite its external-I/O permissions, and write raw coverage to `coverage/integration/`.
The lint configuration currently includes root entrypoints and `src/`, so moving tests outside `src/` also requires
adding the new tree to lint coverage.

`CONTRIBUTING.md` already defines tests by whether they perform external I/O and explicitly permits environment
variable reads in unit tests. It does not yet define where either test class belongs or how integration tests should
be organized. The existing `runtime-entrypoints` specification also requires every test TypeScript file to reside
under `src/`, which conflicts with the requested layout.

## Goals / Non-Goals

**Goals:**

- Make the external-I/O boundary visible in the repository layout.
- Keep unit tests colocated with the package code they exercise.
- Place every integration test under one root `tests/` tree.
- Use the regular `*.test.ts` filename convention for integration tests after relocation.
- Preserve source-oriented navigation for module-specific integration tests and use semantic grouping for broader
  scenarios.
- Keep the existing integration permissions, coverage profile location, coverage threshold, and validation commands.
- Document the classification and placement rules in `CONTRIBUTING.md`.

**Non-Goals:**

- Changing application or deployment behavior.
- Rewriting integration-test logic beyond import and repository-relative path adjustments required by relocation.
- Reclassifying tests that only read environment variables as integration tests.
- Introducing a new test framework, dependency, or coverage policy.

## Decisions

### Use `tests/` exclusively for integration tests

All tests that perform filesystem, process, network, database, or other external I/O will live under the root
`tests/` directory. Unit tests will continue to use package-colocated `*.test.ts` files under `src/`.

Integration tests beneath `tests/` will also use `*.test.ts`; they will not retain the `*.integration_test.ts`
suffix. The directory boundary and the performed I/O carry the classification, so repeating the category in every
filename would add noise without additional disambiguation.

This creates a structural boundary that matches the separate Deno tasks and permission models. Keeping both classes
under `src/` was considered, but it leaves classification dependent on filename inspection and conflicts with the
requested repository-level separation.

### Choose layout based on test scope

A module-focused integration test will mirror its source path beneath `tests/`. The existing context test therefore
moves from `src/context.integration_test.ts` to `tests/src/context.test.ts` because it primarily verifies
the file-backed behavior of `src/context.ts`.

Cross-cutting tests will use semantic directories rather than pretending to belong to one source module:

| Current path | Target path |
| --- | --- |
| `src/context.integration_test.ts` | `tests/src/context.test.ts` |
| `src/runtime/main.integration_test.ts` | `tests/runtime/main.test.ts` |
| `src/runtime/process.integration_test.ts` | `tests/runtime/process.test.ts` |
| `src/runtime/serverless.integration_test.ts` | `tests/runtime/serverless.test.ts` |
| `src/runtime/deployment.integration_test.ts` | `tests/deployment/manifests.test.ts` |
| `src/runtime/cloudflare_bundle.integration_test.ts` | `tests/deployment/cloudflare_bundle.test.ts` |

Mirroring every existing `src/runtime/` path was considered, but deployment-manifest and bundling checks describe a
repository-level deployment contract rather than one runtime source file. A completely flat `tests/` directory was
also rejected because it loses both source and domain context as the suite grows.

### Run the integration suite from its directory boundary

`deno task test:integration` will target `tests/` recursively while retaining its current permissions and coverage
arguments. This makes the directory boundary executable and prevents newly added integration tests from being omitted
from a manually maintained file list. The unit-test task remains independently scoped to package-colocated tests so
it continues to run without external-I/O permissions.

### Include relocated tests in repository validation

The Deno lint include list will add `tests/`. Existing test, coverage, formatting, and type-check behavior will remain
in force through the standard validation workflow. `CONTRIBUTING.md` will state both the classification rule and the
placement rule so contributors do not need to infer them from task configuration.

## Risks / Trade-offs

- [Relative imports or root-relative fixture paths break during relocation] -> Update imports based on the target
  directory and run the full integration suite from the repository root.
- [A test is placed by filename rather than actual I/O behavior] -> Make performed I/O, including subprocess and
  network access, the normative classification criterion in `CONTRIBUTING.md` and the specification.
- [New integration tests bypass lint or test execution] -> Include `tests/` in lint inputs and execute the whole
  directory from `test:integration` instead of enumerating files.
- [Semantic folders become subjective] -> Prefer source mirroring whenever one source module is the clear subject;
  use a semantic folder only for entrypoint, deployment, or other cross-cutting contracts.

## Migration Plan

1. Update `CONTRIBUTING.md` with the classification, placement, layout, and `*.test.ts` filename rules.
2. Create `tests/src/`, `tests/runtime/`, and `tests/deployment/`, then move and rename the six existing
   integration-test files according to the mapping above.
3. Update relative imports and preserve repository-root path assumptions used by subprocess and manifest tests.
4. Update `deno.jsonc` so lint includes `tests/` and `test:integration` runs the root integration-test directory with
   the existing permission and coverage configuration.
5. Run formatting, lint, type checking, unit and integration tests, and both coverage verifications.

Rollback is a direct file relocation back to the original paths plus restoration of the previous Deno task and lint
inputs; no production data, public API, or persistent format is affected.

## Open Questions

None. The source-focused versus cross-cutting distinction is sufficiently represented by the explicit migration map
and contributor rule.
