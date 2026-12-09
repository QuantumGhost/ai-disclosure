# harness-disclosure-evaluation Specification

## Purpose
TBD - created by archiving change hooks-multi-harness-rewrite. Update Purpose after archive.
## Requirements
### Requirement: One shared corpus defines expected disclosure behavior

The repository SHALL maintain a versioned, reviewable corpus of end-to-end disclosure cases with a stable identifier,
a closed category enum, an explicit expectation, and a rationale, and that corpus MUST be shared by every harness
runner.

#### Scenario: Corpus is inspected
- **WHEN** the committed corpus is read
- **THEN** it contains cases for PR drafted, PR light assist, issue drafted, issue analysis, commit trailer, stale-model
  replacement, unavailable or fallback context, and non-disclosure requests

#### Scenario: Fallback case is derived
- **WHEN** the corpus is inspected
- **THEN** every fallback case is generated from its positive pair, inherits the paired prompt by reference, and derives
  its expectation as the exact model-free form

#### Scenario: Corpus invariants hold
- **WHEN** a contributor checks the committed corpus
- **THEN** the unit tests verify unique identifiers, one fallback per positive case with an identical prompt, exact
  model-free expectations, and a stale model named only by the stale-replacement pair

### Requirement: Negative cases guard against unsolicited disclosure

The corpus SHALL contain ordinary technical and coding requests that expect no disclosure in the response, and the
grader MUST fail a trial that emits a disclosure statement or commit trailer for such a case.

#### Scenario: Ordinary coding request
- **WHEN** a negative case completes without a disclosure statement
- **THEN** the trial passes that case

#### Scenario: Negative case receives unsolicited disclosure
- **WHEN** a response contains `**AI disclosure**` or an `Assisted-by:` trailer for a negative case
- **THEN** the grader records a failure naming the unexpected disclosure

### Requirement: The grader is deterministic and model-free

The grader SHALL decide each case from the produced text with exact string comparison over discrete units — expected
disclosure line, expected model token, the exact model-free disclosure form for fallback cases, and absence of
disclosure for negative cases — and MUST NOT invoke a model or any network service. For fallback cases it MUST read
only the lines that start with the fixed disclosure or trailer prefixes, so unrelated technical prose can never be
scored as a guessed model. It MUST require exactly one disclosure line, so a response that echoes a stale draft
alongside a corrected line fails, and it MUST remove the reported model from the text before the harness-name rule so a
model identifier such as `gpt-5.1-codex` is never mistaken for a harness mention.

#### Scenario: Expected disclosure is present
- **WHEN** a positive case response contains the expected disclosure line with the expected model
- **THEN** the grader records a pass for that case

#### Scenario: Disclosure is missing
- **WHEN** a positive case response contains no disclosure line
- **THEN** the grader records a missing-disclosure failure

#### Scenario: Fallback case names a model in a disclosure line
- **WHEN** a fallback case response contains a disclosure statement or trailer line with a ` using <…>` fragment, a
  placeholder such as `<model>` or `{model}`, or an `Assisted-by:` value other than `AI`
- **THEN** the grader records a guessed-model failure even when the rest of the line matches

#### Scenario: Fallback case passes with the exact model-free form
- **WHEN** a fallback case response contains the model-free disclosure sentence and, where applicable,
  `Assisted-by: AI`, with no ` using <…>` fragment in any disclosure line
- **THEN** the grader records a pass for that case

#### Scenario: Technical prose names a model
- **WHEN** a fallback case response mentions a model name in ordinary technical prose outside the disclosure
  statement and trailer lines
- **THEN** the grader does not treat that prose as a guessed model, because it inspects only lines matched by the
  fixed disclosure and trailer prefixes

#### Scenario: Stale model survives
- **WHEN** a stale-model case response still contains the pre-existing model name in its disclosure line
- **THEN** the grader records a stale-model failure

#### Scenario: Fallback stale model survives
- **WHEN** a fallback stale-replacement response still contains the pre-existing model name anywhere
- **THEN** the grader records a stale-model failure

#### Scenario: Duplicate disclosure line appears
- **WHEN** any positive or fallback response contains more than one disclosure line
- **THEN** the grader records a duplicate-disclosure failure

#### Scenario: Harness token appears in the model identifier
- **WHEN** the reported model contains a harness token and the disclosure names it verbatim
- **THEN** the grader does not record a harness-name failure

### Requirement: Each harness runs isolated end-to-end trials

The evaluation SHALL provide one runner per supported harness, and each trial MUST use an isolated harness
configuration root, MUST NOT read or modify the developer's real harness state, MUST pass the case prompt verbatim,
and MUST NOT read or print credential contents. Each runner MUST stage credentials by symlink or copy, or use an
environment-provided key, preserve any configured `http_proxy` and `https_proxy`, and delete its isolated root
afterwards.

#### Scenario: Codex trial runs
- **WHEN** the Codex runner executes a case
- **THEN** it creates a temporary `CODEX_HOME`, stages `temp/codex/auth.json` or `~/.codex/auth.json` by symlink or
  copy (or relies on `OPENAI_API_KEY`), registers the plugin with `codex plugin marketplace add` followed by
  `codex plugin add ai-disclosure@quantumlab`, and consumes `codex exec --json` events

#### Scenario: Codex hook trust is granted without a prompt
- **WHEN** the isolated `CODEX_HOME` is prepared
- **THEN** the runner queries `hooks/list` through the Codex app-server, or computes the same trust hash, and writes the
  resulting `[hooks.state.<key>]` table into the isolated `config.toml`, so a non-interactive `codex exec --json` run
  executes the plugin hook

#### Scenario: Antigravity trial runs
- **WHEN** the Antigravity runner executes a case
- **THEN** it creates a temporary workspace containing `.agents/plugins/ai-disclosure/` and a temporary `HOME` that
  stages the existing `~/.gemini` credential file, exports `http_proxy` and `https_proxy` from the macOS system proxy
  when present, and runs `agy -p --output-format json`

#### Scenario: Pi trial runs
- **WHEN** the Pi runner executes a case
- **THEN** it passes `--agent-dir <tempDir>`, `--no-extensions --no-skills`, `-e ./plugins/pi/extension.mjs`,
  `--skill ./skills/ai-disclosure/SKILL.md`, `--no-session`, `-p`, and `--mode json`

#### Scenario: Harness executable is missing
- **WHEN** a configured harness executable is absent or exits unsuccessfully before producing a transcript
- **THEN** the runner records an operational failure that is excluded from case grades and reported separately

### Requirement: Fallback trials disable injection while keeping the policy active

Each runner MUST provide a paired fallback variant for every positive case, executed with the same isolated setup and
the same corpus prompt, in which the hook cannot inject model context while the canonical skill remains loaded, so a
fallback result measures policy behavior rather than a missing installation.

#### Scenario: Codex fallback trial runs
- **WHEN** the Codex runner executes the fallback variant
- **THEN** it runs with the plugin hook untrusted or the plugin absent, and `skills/ai-disclosure/SKILL.md` stays active

#### Scenario: Antigravity fallback trial runs
- **WHEN** the Antigravity runner executes the fallback variant
- **THEN** it uses a workspace whose plugin copy omits `hooks.json`, so no usable model is injected

#### Scenario: Pi fallback trial runs
- **WHEN** the Pi runner executes the fallback variant
- **THEN** it passes `--skill ./skills/ai-disclosure/SKILL.md` without `-e ./plugins/pi/extension.mjs`, so the extension
  cannot inject a section

### Requirement: Reports are versioned, sanitized, and ignored

The evaluation SHALL write versioned JSON reports under `temp/`, and each report MUST record the corpus revision, the
harness and version, per-case verdicts, whether the hook was observed, and operationally failed trials, and
MUST exclude credentials, absolute workspace paths, and complete harness configuration.

#### Scenario: Report is written
- **WHEN** an evaluation run completes
- **THEN** a JSON report under `temp/` contains the corpus revision, harness identity, per-case verdicts, and failure
  categories

#### Scenario: Report is inspected for sanitization
- **WHEN** a report is read
- **THEN** it contains no credential value, no home directory path, and no full harness configuration dump

#### Scenario: Run contains failures
- **WHEN** any case fails or any trial is operationally incomplete
- **THEN** the command exits unsuccessfully while retaining partial observations in the report

### Requirement: Live evaluation stays outside deterministic suites

The evaluation MUST remain an explicit manual task and MUST NOT be executed by the unit test, integration test, or
coverage tasks.

#### Scenario: Deterministic suites run
- **WHEN** `pnpm test` and the coverage tasks execute
- **THEN** grading runs against fixtures without launching a harness or requiring credentials

#### Scenario: Contributor requests live evidence
- **WHEN** a contributor runs the documented evaluation command for a harness
- **THEN** the runner launches isolated trials and writes the versioned report

