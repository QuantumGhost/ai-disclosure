# ai-disclosure-policy Specification

## Purpose
TBD - created by archiving change hooks-multi-harness-rewrite. Update Purpose after archive.
## Requirements
### Requirement: One canonical policy defines all disclosure text

The repository SHALL maintain `skills/ai-disclosure/SKILL.md` as the single hand-edited source of the disclosure
policy, and that policy MUST contain no harness name, product name, or runtime name in any disclosure sentence.

#### Scenario: Canonical policy is inspected
- **WHEN** a maintainer opens `skills/ai-disclosure/SKILL.md`
- **THEN** it contains the PR, issue, and commit-trailer disclosure forms, the model-free fallbacks, and the rules for
  resolving the model, and it names no harness

#### Scenario: Distribution copy is compared
- **WHEN** a plugin copy of the skill is compared with the canonical file
- **THEN** the copy is byte-identical and no second wording source exists in the repository

### Requirement: Model names come only from injected authoritative context

The policy SHALL instruct the agent to take the model name only from the injected `<ai_disclosure_model_context>`
block, to use that value verbatim, and MUST forbid deriving a model from self-identification, defaults, model families,
repository files, harness configuration, or earlier disclosure text.

#### Scenario: Injected context reports a known model
- **WHEN** the injected block reports a model and the artifact needs a disclosure
- **THEN** the agent writes that exact model value into the disclosure form

#### Scenario: Existing text names a stale or placeholder model
- **WHEN** an artifact already contains a disclosure naming a different model or a literal placeholder
- **THEN** the agent replaces it with the injected model, and replaces it with the model-free form when no model is
  available

#### Scenario: Injected context is unavailable or absent
- **WHEN** the injected block is absent or reports `unavailable`
- **THEN** the agent uses the model-free fallback, never guesses, and never emits a placeholder

#### Scenario: Injected context reports unknown reasoning
- **WHEN** the injected block reports `unknown_reasoning`
- **THEN** the agent writes that usable model and treats only the reasoning level as unavailable, because
  `unknown_reasoning` always carries a model and never triggers the model-free fallback

### Requirement: Disclosure statements use fixed artifact forms

The policy SHALL define exactly one disclosure form per artifact and degree of involvement, with fixed wording that
names the model where one is available.

#### Scenario: Pull request was primarily drafted by AI
- **WHEN** AI drafted the substance of a pull request
- **THEN** the body starts with `**AI disclosure**: This PR was primarily drafted with AI using <model>. I have reviewed and edited the final diff, and I am responsible for the content.`

#### Scenario: Pull request was lightly assisted by AI
- **WHEN** AI provided limited assistance on a pull request
- **THEN** the body starts with `**AI disclosure**: This PR was AI-assisted using <model>. I have reviewed the final diff, and I am responsible for the content.`

#### Scenario: Issue was drafted by AI
- **WHEN** AI drafted the substance of an issue
- **THEN** the body starts with `**AI disclosure**: This issue was drafted with AI using <model>. I have reviewed the report, and I am responsible for the content.`

#### Scenario: Issue was drafted and analyzed by AI
- **WHEN** AI drafted the issue and analyzed its cause
- **THEN** the body starts with `**AI disclosure**: This issue was drafted and analyzed with AI using <model>. I have reviewed the analysis, and I am responsible for the content.`

#### Scenario: Commit carries material AI assistance
- **WHEN** a commit includes materially AI-assisted work
- **THEN** the commit message ends with the trailer `Assisted-by: <model>`

### Requirement: Model-free fallbacks omit the model entirely

The policy SHALL define model-free forms for every artifact and MUST NOT emit a placeholder, an empty model value, or
a guessed model name when the model is unavailable. The model-free fallback applies in exactly two situations: the
injected block is absent, or the injected block reports `unavailable`. A block that reports `known` or
`unknown_reasoning` always supplies a usable model and MUST NOT fall back. For the pull-request and issue forms the
model-free form is the model form with the ` using <model>` fragment removed; for the commit trailer it is
`Assisted-by: AI`, with the model value replaced by the literal `AI`.

#### Scenario: Pull request uses the model-free form
- **WHEN** a pull request disclosure is written without a usable model
- **THEN** it reads `**AI disclosure**: This PR was primarily drafted with AI. I have reviewed and edited the final diff, and I am responsible for the content.`

#### Scenario: Issue and commit trailer use the model-free forms
- **WHEN** an issue or commit disclosure is written without a usable model
- **THEN** the issue form is the model form without the ` using <model>` fragment, and the commit trailer reads
  exactly `Assisted-by: AI`

#### Scenario: Placeholder would survive an edit
- **WHEN** a generated disclosure would contain `<model>`, an empty value, or an interpolated placeholder
- **THEN** the policy requires the model-free form instead

### Requirement: Reasoning level appears only on explicit request

The policy MUST NOT include a reasoning level or thinking level in any disclosure unless the user explicitly asks for
it, and MUST NOT include one merely because the injected context reports it.

#### Scenario: User does not request reasoning detail
- **WHEN** the injected context reports a reasoning level and the user did not ask for it
- **THEN** the disclosure names only the model

#### Scenario: User explicitly requests reasoning detail
- **WHEN** the user asks for the reasoning level in the disclosure
- **THEN** the policy permits appending the injected reasoning level to the model value

