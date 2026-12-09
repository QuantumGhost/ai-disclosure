# test-suite-organization Specification

## Purpose
TBD - created by archiving change organize-integration-tests. Update Purpose after archive.
## Requirements
### Requirement: Tests are classified by external I/O

The project MUST classify a test as an integration test when it performs filesystem, process, network, database, or
other external I/O, and MUST classify a test that performs no such I/O as a unit test. Reading environment variables
alone MUST remain permitted in a unit test and MUST NOT by itself make the test an integration test.

#### Scenario: Test performs external I/O
- **WHEN** a test reads or writes a file, spawns or communicates with a process, accesses a network service, or
  performs another external I/O operation
- **THEN** the test is classified as an integration test

#### Scenario: Test only reads environment variables
- **WHEN** a test reads environment variables but performs no other external I/O
- **THEN** the test is classified as a unit test

#### Scenario: Test performs no I/O
- **WHEN** a test exercises repository code with in-memory values only
- **THEN** the test is classified as a unit test

### Requirement: Unit and integration tests use separate directory boundaries

The project MUST keep unit tests colocated with the source package or repository script they exercise as `*.test.ts`
files, which means both the package trees under `src/` and the tooling modules under `scripts/`, and MUST place every
integration test under the root `tests/` directory, and the two test projects MUST be selectable through separate pnpm
scripts. The unit project glob MUST include both `src/**/*.test.ts` and `scripts/**/*.test.ts` so colocated script unit
tests are discovered and executed.

#### Scenario: Package unit test is added
- **WHEN** a test exercises package behavior without external I/O
- **THEN** the test is placed alongside the applicable source package under `src/` and runs through the unit project

#### Scenario: Script unit test is added
- **WHEN** a test exercises a repository tooling module under `scripts/` without external I/O
- **THEN** the test is placed beside that module as `scripts/**/*.test.ts`, is discovered by the unit project glob, and
  runs through the unit project

#### Scenario: Integration test is added
- **WHEN** a test performs external I/O
- **THEN** the test is placed under the root `tests/` directory, uses a `*.test.ts` filename, and runs through the
  integration project

### Requirement: Integration-test layout reflects test scope

The project MUST mirror the applicable source directory structure beneath `tests/` when an integration test primarily
targets part of a specific source package, and MUST use a semantically named directory when an integration test
verifies a cross-cutting or repository-level contract.

#### Scenario: Integration test targets a source module
- **WHEN** an integration test primarily verifies I/O behavior belonging to a specific module under `src/`
- **THEN** its directory beneath `tests/` mirrors the source module's directory structure

#### Scenario: Integration test verifies a cross-cutting contract
- **WHEN** an integration test verifies bundle packaging, installation, evaluation, or another behavior spanning
  multiple source modules
- **THEN** it is placed in a semantically named directory beneath `tests/`

### Requirement: Repository workflow enforces the test organization

The project MUST document the test classification and placement rules in `CONTRIBUTING.md`, MUST include the root
`tests/` tree in lint validation, and MUST execute both test projects through pnpm scripts. Each coverage script MUST
run exactly one Vitest project with the `@vitest/coverage-v8` provider, write its V8 profile to `coverage/unit/` or
`coverage/integration/`, and enforce that project's own line, branch, and function thresholds, so that neither project
inherits the other's threshold.

#### Scenario: Contributor reviews testing guidance
- **WHEN** a contributor reads the testing section of `CONTRIBUTING.md`
- **THEN** it defines the I/O-based classification, the environment-variable exception, package-colocated unit tests,
  the `*.test.ts` layout under `tests/`, and the two coverage commands

#### Scenario: Unit coverage is verified
- **WHEN** `pnpm run coverage:unit` runs
- **THEN** the unit project executes with V8 coverage written to `coverage/unit/` and the command fails below 90% lines,
  branches, or functions

#### Scenario: Integration coverage is verified
- **WHEN** `pnpm run coverage:integration` runs
- **THEN** the integration project executes with V8 coverage written to `coverage/integration/` and the command fails
  below 80% lines, branches, or functions over the runtime modules the integration suite exercises

#### Scenario: Integration coverage reaches the threshold
- **WHEN** the integration suite is assembled
- **THEN** it exercises adapter I/O directly — the filesystem dedupe store, state-directory resolution, and hook runner
  wiring — together with the build and skill-sync scripts and the evaluation harness logic, in addition to black-box
  subprocess tests of the built `.mjs` bundles, so the 80% threshold is attainable from measured code rather than from
  assumed coverage

#### Scenario: Live harness runners stay outside the coverage gate
- **WHEN** coverage thresholds are configured
- **THEN** the live Codex, Antigravity, and Pi CLI subprocess runners are excluded in `vitest.config.ts`, because they
  require credentials and network access and are not executed by any deterministic suite

#### Scenario: Coverage is verified after relocation
- **WHEN** the unit and integration coverage tasks run
- **THEN** raw profiles land under `coverage/unit/` and `coverage/integration/` and each project enforces its own line,
  branch, and function threshold — 90% for unit and 80% for integration

#### Scenario: Integration validation runs
- **WHEN** the repository integration test and lint tasks execute
- **THEN** every integration test under `tests/` is eligible for execution and lint validation

