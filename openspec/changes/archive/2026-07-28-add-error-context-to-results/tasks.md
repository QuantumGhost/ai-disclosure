## 1. Result Foundation

- [x] 1.1 Add unit tests for error-context creation, immutable append ordering, trace identity, and recovery-field isolation, then run them to observe the expected failure
- [x] 1.2 Implement the portable constrained result aliases and error-context helpers, then make the focused unit tests pass
- [x] 1.3 Update source-package architecture tests and documentation for the result package, then verify the architecture integration test

## 2. Synchronous Expected Failures

- [x] 2.1 Update process, deployment, and hosted-configuration tests to assert semantic variants separately from diagnostic context, then run them against the old failure shapes to observe failure
- [x] 2.2 Migrate process, deployment, and hosted-configuration failures to the constrained result types, origin traces, and domain discriminators, then make their unit tests pass

## 3. Hosted Request Failures

- [x] 3.1 Update authentication, request-control, and hosted-boundary tests for traced failures and unexpected-error reporting, then run them against the old implementation to observe failure
- [x] 3.2 Migrate authentication and request-control failures, preserve direct propagation, and report original unknown errors at the hosted boundary while retaining sanitized responses
- [x] 3.3 Run the complete hosted unit-test group and fix any result composition, cleanup, or projection regressions

## 4. Guidance and Validation

- [x] 4.1 Update `CONTRIBUTING.md` and `AGENTS.md` with the constrained result, trace, context, discriminator, and boundary-reporting policy
- [x] 4.2 Run formatting, linting, type checking, unit tests, integration tests, and both coverage verifications
- [x] 4.3 Run the Cloudflare bundle regression and validate the OpenSpec change
