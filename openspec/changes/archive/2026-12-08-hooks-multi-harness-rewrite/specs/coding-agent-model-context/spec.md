## ADDED Requirements

### Requirement: Model context is normalized into three explicit states

The core SHALL represent model context as a discriminated union over a native string enum with exactly three states:
`known` when a model and a reasoning level are both present, `unknown_reasoning` when a usable model is present and the
reasoning level is `null`, and `unavailable` when no explicit single model is available. The enum member for the middle
state MUST be `ModelContextState.UnknownReasoning` with the wire value `unknown_reasoning`, and no state name MUST be
the bare word `unknown`. The three variants MUST be plain TypeScript types with non-nullable state-specific fields, and
`normalizeModelContext` MUST be their only constructor, so a contradictory combination is unrepresentable.

#### Scenario: Harness reports model and reasoning level
- **WHEN** a harness payload contains a model and a reasoning level
- **THEN** the normalized context is `known` with both values non-null

#### Scenario: Harness reports a model without a reasoning level
- **WHEN** a harness payload contains a model and no reasoning level
- **THEN** the normalized context is `unknown_reasoning` with a non-null model, a `null` reasoning level, and an
  explicit reason

#### Scenario: Harness reports no single model
- **WHEN** a harness payload contains no explicit model value
- **THEN** the normalized context is `unavailable` with null model and reasoning level plus an explicit reason

#### Scenario: Contradictory state is constructed
- **WHEN** a caller tries to build a `known` context without a model or reasoning level
- **THEN** the type system rejects it, because the variant's fields are non-nullable and the normalizer is the only
  constructor

### Requirement: Non-attributable model selections are unavailable

The core MUST treat a literal `auto` model value and a battle-mode invocation as `unavailable`, because neither
identifies a single model, and MUST NOT expand, strip, or rewrite any other reported model value.

#### Scenario: Routing policy is reported instead of a model
- **WHEN** a harness reports the model value `auto`
- **THEN** the context is `unavailable` with an `auto` reason and no model value

#### Scenario: Battle mode is active
- **WHEN** an Antigravity payload reports `isBattleMode: true`
- **THEN** the context is `unavailable` with a battle-mode reason regardless of the reported model name

#### Scenario: Model value carries a vendor effort suffix
- **WHEN** a harness reports a model value that includes an effort or variant suffix
- **THEN** the context keeps that value verbatim and performs no normalization

### Requirement: Context injection renders one deterministic block

The core SHALL render injected context as one block delimited by `<ai_disclosure_model_context>` and
`</ai_disclosure_model_context>` with fixed field order, fixed labels, and fixed instruction text, and the renderer MUST
be pure so identical input produces byte-identical output.

#### Scenario: Known context is rendered
- **WHEN** a `known` context is rendered
- **THEN** the block reports the model and reasoning level plus the instruction to use the model verbatim and omit the
  reasoning level unless asked

#### Scenario: Unknown reasoning is rendered
- **WHEN** an `unknown_reasoning` context is rendered
- **THEN** the block reports the model and an instruction never to invent or mention a reasoning level, and it emits no
  `reasoning_level:` line at all

#### Scenario: Unavailable context is rendered
- **WHEN** an `unavailable` context is rendered
- **THEN** the block reports `model: unavailable` and the reason, and instructs the agent to use the model-free form and
  never guess a model

#### Scenario: Rendered block feeds a neutral policy
- **WHEN** any block is rendered
- **THEN** it contains no harness name, product name, or runtime name

### Requirement: Injection is deduplicated per session

The dedupe rules SHALL decide injection from the last injected context signature per validated session and MUST
require injection only when no record exists, when the state, model, or reasoning level changed, or when the harness
reports a fresh session, compaction, or clear. The rules MUST be pure: they receive a record and a normalized context
and return a decision.

#### Scenario: First invocation injects
- **WHEN** a session has no recorded injection
- **THEN** the adapter emits the rendered block

#### Scenario: Repeated invocation is unchanged
- **WHEN** a session already injected the same signature
- **THEN** the adapter emits its empty envelope and leaves the persisted history untouched

#### Scenario: Model changes mid-session
- **WHEN** the reported model or reasoning level differs from the recorded signature
- **THEN** the adapter injects the new context in the same session

#### Scenario: Harness signals a fresh session
- **WHEN** the harness reports a startup, clear, or compaction event
- **THEN** the adapter injects regardless of the recorded signature

### Requirement: Dedupe state is isolated, validated, and non-blocking

Dedupe rules MUST be pure and I/O-free in the core, which SHALL own session-identifier validation, signature
computation, the injection decision, the record schema, and a `DedupeStore` port interface only. The filesystem
implementation and the state-directory resolution MUST live in the adapter tree, MUST key state by the validated
session identifier rather than raw stdin, and MUST write atomically. A resolved directory MUST follow this precedence:
`PLUGIN_DATA` first, then `artifactDirectoryPath/scratch/` for Antigravity, then an OS temp directory. Unreadable or
invalid state MUST be treated as no record so that a state failure never suppresses injection.

#### Scenario: Session identifier is empty or path-like
- **WHEN** a harness payload supplies an empty identifier or one containing path separators, traversal segments, or
  characters outside the accepted set
- **THEN** the adapter treats it as an expected state failure, skips persistence, writes one static sanitized
  diagnostic to stderr, and still emits the injected block with a zero exit status

#### Scenario: State file is corrupt
- **WHEN** a recorded state file cannot be parsed or fails its schema
- **THEN** the adapter treats it as no record, emits the injected block, and rewrites the record; if that write then
  fails, it keeps the injected block and reports the write failure only on stderr

#### Scenario: State directory is unavailable
- **WHEN** the state directory cannot be created or written
- **THEN** the adapter writes one static sanitized diagnostic to stderr and still emits the injected block

#### Scenario: Dedupe rules are unit-tested without a filesystem
- **WHEN** a colocated unit test exercises identifier validation, signature comparison, or the injection decision
- **THEN** it runs against an in-memory store double and performs no file, process, or network I/O

#### Scenario: Two hooks run for one session
- **WHEN** two hook processes handle the same session concurrently
- **THEN** each write is atomic and no partially written state is observable

### Requirement: Antigravity hook events are gated individually and tolerate omitted protojson defaults

The Antigravity adapter MUST handle `PreInvocation` and `SessionStart` as distinct events. `PreInvocation` MUST run the
full pipeline only when `invocationNum` is `0`, and MUST emit `{}` for any `invocationNum` greater than `0` without
reading or mutating dedupe state. `PreInvocation` carries the per-turn invocation counter, whose value is `0` at the
start of every user turn and `1, 2, …` on follow-up tool rounds within that same turn. `SessionStart` carries neither
`source` nor `invocationNum` and MUST be treated as a fresh session that injects regardless of a recorded signature.
Because Antigravity serializes payloads as protojson, which omits default scalar values, the boundary schema MUST
treat `invocationNum` (default `0`) and `isBattleMode` (default `false`) as optional.

#### Scenario: First invocation of a user turn is handled
- **WHEN** a `PreInvocation` payload reports `invocationNum` equal to `0`
- **THEN** the adapter applies the full pipeline and injects unless the recorded signature already matches

#### Scenario: Follow-up tool round in the same turn is skipped
- **WHEN** a `PreInvocation` payload reports an `invocationNum` greater than `0`
- **THEN** the adapter emits `{}` and performs no dedupe read or write

#### Scenario: Model changes at the next user turn
- **WHEN** a new user turn starts with a different `modelName` than the recorded signature
- **THEN** the first invocation of that turn injects the new context in the same conversation

#### Scenario: Session start is handled
- **WHEN** Antigravity sends a `SessionStart` payload without `source` or `invocationNum`
- **THEN** the adapter treats it as a fresh session and injects regardless of the recorded signature

#### Scenario: Protojson omits a default scalar
- **WHEN** a payload omits `invocationNum` or `isBattleMode`
- **THEN** the schema accepts it, treats the missing counter as `0`, and treats the missing battle-mode flag as `false`

### Requirement: Each harness adapter maps its own payload into the shared core

The repository SHALL provide one adapter per supported harness and each adapter MUST parse only its own event payload,
discard unrelated fields, and produce the shared normalized context plus a validated session identifier. An adapter
MUST NOT implement its own rendering or signature comparison.

#### Scenario: Codex session start is handled
- **WHEN** Codex sends a `SessionStart` payload
- **THEN** the adapter reads the session identifier, the event name, the model, and the optional source, and produces
  `unknown_reasoning` context for that model

#### Scenario: Codex prompt submission is handled
- **WHEN** Codex sends a `UserPromptSubmit` payload
- **THEN** the adapter applies the same projection and dedupe rules as a session start

#### Scenario: Antigravity invocation is handled
- **WHEN** Antigravity sends a `PreInvocation` payload with `invocationNum` equal to `0`
- **THEN** the adapter reads the conversation identifier, the model name, the battle-mode flag, the invocation number,
  and the artifact directory, and produces the normalized context

#### Scenario: Pi reads live session state
- **WHEN** Pi runs `before_agent_start`
- **THEN** the extension reads `ctx.model.id`, the pure model identifier with no provider prefix, and the thinking
  level from `ctx.thinkingLevel` when present or from the Pi API accessor otherwise

#### Scenario: Pi replaces the section in place
- **WHEN** the Pi handler runs
- **THEN** it assigns `event.systemPromptOptions.sections["ai_disclosure"]` in place, so a later run replaces the block
  instead of appending a second one, and it writes no dedupe state file

### Requirement: Model context is never inferred from ambient sources

The core and every adapter MUST NOT derive a model or reasoning level from environment variables, repository files,
harness configuration files, prior conversation text, or process identity when the payload does not supply one.

#### Scenario: Environment resembles model context
- **WHEN** the hook process environment contains model-like variable values and the payload contains no model
- **THEN** the context is `unavailable`

#### Scenario: Repository mentions a model
- **WHEN** the working tree or configuration contains model names and the payload contains no model
- **THEN** the context is `unavailable`

## REMOVED Requirements

### Requirement: Query active coding agent model context

### Requirement: Avoid inferred model disclosure data

### Requirement: Support Codex-oriented context inputs

### Requirement: Use Deno runtime and validation boundaries

### Requirement: Treat request metadata as sensitive untrusted input

### Requirement: Hosted context is exposed through the tool surface

### Requirement: Model-context tool publishes an era-independent schema contract

### Requirement: Advertise intent-oriented model-context tool metadata

### Requirement: Discourage unsupported model self-identification

### Requirement: Publish accurate model-context tool annotations
