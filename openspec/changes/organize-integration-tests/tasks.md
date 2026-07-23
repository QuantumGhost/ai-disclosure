## 1. Contributor Policy

- [ ] 1.1 Update `CONTRIBUTING.md` to define external-I/O integration tests, the environment-variable exception for
  unit tests, package-colocated unit-test placement, the source-mirrored or semantic layout under `tests/`, and the
  regular `*.test.ts` filename convention for integration tests.

## 2. Integration-Test Migration

- [ ] 2.1 Move the module-focused context integration test to `tests/src/context.test.ts` and update its
  source import for the mirrored directory structure.
- [ ] 2.2 Move and rename the main, process, and serverless cross-cutting integration tests to `main.test.ts`,
  `process.test.ts`, and `serverless.test.ts` under `tests/runtime/`, updating source imports while preserving
  repository-root subprocess behavior.
- [ ] 2.3 Move and rename the deployment manifest and Cloudflare bundle integration tests to
  `tests/deployment/manifests.test.ts` and `tests/deployment/cloudflare_bundle.test.ts`, preserving their
  repository-root configuration and fixture paths.
- [ ] 2.4 Verify that no `*.integration_test.ts` files remain in the repository and that all six migrated `*.test.ts`
  files are present under `tests/`.

## 3. Test and Lint Configuration

- [ ] 3.1 Update `deno task test:integration` to execute the root `tests/` tree recursively while retaining the existing
  external-I/O permissions, raw coverage destination, and clean coverage behavior.
- [ ] 3.2 Add `tests/` to the Deno lint inputs without changing the unit-test task or either coverage threshold.

## 4. Validation

- [ ] 4.1 Run `deno task fmt`, `deno task lint`, and `deno task check` and resolve relocation-related failures.
- [ ] 4.2 Run `deno task test` to regenerate both raw coverage profiles and verify the unit and integration suites.
- [ ] 4.3 Run `deno task coverage:unit` and `deno task coverage:integration` to verify the existing line, branch, and
  function thresholds after relocation.
