# test-suite-organization Specification

## Purpose
TBD - created by archiving change organize-integration-tests. Update Purpose after archive.
## Requirements
### Requirement: Tests are classified by external I/O

The project MUST classify a test as an integration test when it performs filesystem, process, network, database, or
other external I/O, and MUST classify a test that performs no such I/O as a unit test. Reading environment variables
alone MUST remain permitted in a unit test and MUST NOT by itself make the test an integration test.

#### Scenario: Test performs external I/O

- **WHEN** a test reads or writes a file, starts or communicates with a process, accesses a network service, accesses
  a database, or performs another external I/O operation
- **THEN** the test is classified as an integration test

#### Scenario: Test only reads environment variables

- **WHEN** a test reads environment variables but performs no other external I/O
- **THEN** the test is classified as a unit test

#### Scenario: Test performs no I/O

- **WHEN** a test exercises repository code without external I/O
- **THEN** the test is classified as a unit test

### Requirement: Unit and integration tests use separate directory boundaries

The project MUST keep unit tests colocated with the source package they exercise and MUST place every integration
test under the root `tests/` directory rather than within a source package. Integration-test files under `tests/`
MUST use the regular `*.test.ts` filename convention and MUST NOT retain an `integration` marker in the filename.

#### Scenario: Package unit test is added

- **WHEN** a test exercises package behavior without external I/O
- **THEN** the test is placed alongside the applicable source package under `src/`

#### Scenario: Integration test is added

- **WHEN** a test performs external I/O
- **THEN** the test is placed under the root `tests/` directory, uses a `*.test.ts` filename, and is not placed under
  `src/` or named `*.integration_test.ts`

### Requirement: Integration-test layout reflects test scope

The project MUST mirror the applicable source directory structure beneath `tests/` when an integration test primarily
targets part of a specific source module, and MUST use a semantically named directory when an integration test verifies
a cross-cutting or repository-level contract.

#### Scenario: Integration test targets a source module

- **WHEN** an integration test primarily verifies I/O behavior belonging to a specific module under `src/`
- **THEN** its directory beneath `tests/` mirrors the source module's directory structure

#### Scenario: Integration test verifies a cross-cutting contract

- **WHEN** an integration test verifies an entrypoint, deployment, packaging, or other behavior spanning multiple
  source modules
- **THEN** it is placed in a semantically named directory beneath `tests/`

### Requirement: Repository workflow enforces the test organization

The project MUST document the test classification and placement rules in `CONTRIBUTING.md`, MUST include the root
`tests/` tree in repository lint validation, and MUST execute all tests under that tree through the integration-test
task with the required external-I/O permissions and existing integration coverage policy.

#### Scenario: Contributor reviews testing guidance

- **WHEN** a contributor reads the testing section of `CONTRIBUTING.md`
- **THEN** it defines the I/O-based classification, the environment-variable exception, package-colocated unit tests,
  and the `*.test.ts` source-mirrored or semantic integration-test layout under `tests/`

#### Scenario: Integration validation runs

- **WHEN** the repository integration-test and lint tasks execute
- **THEN** every integration test under `tests/` is eligible for execution and lint validation with the configured
  integration permissions and coverage output

#### Scenario: Coverage is verified after relocation

- **WHEN** unit and integration coverage verification runs after the test migration
- **THEN** raw profiles remain separated under `coverage/unit/` and `coverage/integration/` and the existing line,
  branch, and function thresholds remain enforced
