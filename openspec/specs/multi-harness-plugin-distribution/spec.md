# multi-harness-plugin-distribution Specification

## Purpose
TBD - created by archiving change hooks-multi-harness-rewrite. Update Purpose after archive.
## Requirements
### Requirement: One canonical policy ships to three harness packages

The repository SHALL provide exactly three distribution packages — `plugins/codex`, `plugins/antigravity`, and
`plugins/pi` — each carrying the canonical policy from `skills/ai-disclosure/SKILL.md`, and no package MUST contain a
second independent copy of the policy text.

#### Scenario: Codex plugin root is inspected
- **WHEN** `plugins/codex` is enumerated
- **THEN** it contains `.codex-plugin/plugin.json`, `hooks/hooks.json`, `hooks/hook.mjs`, and
  `skills/ai-disclosure/SKILL.md`

#### Scenario: Antigravity plugin root is inspected
- **WHEN** `plugins/antigravity` is enumerated
- **THEN** it contains `plugin.json`, `hooks.json`, `hook.mjs`, and `skills/ai-disclosure/SKILL.md`, and `plugin.json`
  declares `"name": "ai-disclosure"`

#### Scenario: Pi package is inspected
- **WHEN** the root `package.json` is read
- **THEN** its `pi` field points at `./plugins/pi/extension.mjs` and `./skills`

### Requirement: Distribution artifacts are self-contained ESM bundles

Every executable distribution file MUST be a single-file ESM bundle produced by the repository build with zero runtime
package dependencies, and it MUST NOT require a package manager, a build step, or a TypeScript loader at install time.

#### Scenario: Bundle imports are inspected
- **WHEN** a committed bundle is parsed
- **THEN** its only imports are Node built-ins and it contains no bare package specifier

#### Scenario: Bundle runs without installed dependencies
- **WHEN** a bundle is executed from a directory with no `node_modules`
- **THEN** it parses its stdin, applies the dedupe rules, and writes its output envelope

#### Scenario: Install path requires no build
- **WHEN** a user installs any of the three packages
- **THEN** installation copies or loads committed files and never runs a build command

#### Scenario: Bundle composition is inspected
- **WHEN** the Pi extension bundle is compared with the hook bundles
- **THEN** it carries only the model context and injection renderer, with no `zod`, no `neverthrow`, and no dedupe store

### Requirement: Distribution policy copies stay byte-identical

The repository SHALL generate the plugin policy copies from the canonical file and MUST fail validation when a copy
differs from the canonical policy in any byte.

#### Scenario: Copy drifts from the canonical policy
- **WHEN** a maintainer edits one plugin copy without regenerating
- **THEN** the synchronization check fails and names the drifting file

#### Scenario: Synchronization task runs
- **WHEN** `pnpm run sync:skills` completes
- **THEN** every plugin copy is byte-identical to `skills/ai-disclosure/SKILL.md`

### Requirement: Committed bundles are verified against their sources

The repository MUST provide a check that rebuilds every bundle from `src/` and fails when a committed bundle differs
from the rebuild, and that check MUST run in the documented validation workflow.

#### Scenario: Source changes without a rebuild
- **WHEN** an adapter source changes and the committed bundle is not regenerated
- **THEN** the bundle check fails and identifies the stale artifact

#### Scenario: Bundle is regenerated
- **WHEN** `pnpm run build` runs after a source change
- **THEN** it rebuilds the three bundles, synchronizes the policy copies, and the committed bundles match a fresh
  rebuild byte for byte

#### Scenario: Check is invoked
- **WHEN** `pnpm run check:bundles` runs
- **THEN** it executes the same build module with `--check` and writes only to `temp/bundles/`

### Requirement: The Codex plugin declares hooks and no MCP servers

The Codex plugin manifest MUST declare the skill directory and the hook configuration, MUST NOT declare an MCP server
or a remote endpoint, and MUST document that Codex requires explicit hook trust approval before the hook runs.

#### Scenario: Plugin manifest is inspected
- **WHEN** `.codex-plugin/plugin.json` is read
- **THEN** it declares `skills: "./skills/"` and `hooks: "./hooks/hooks.json"` and contains no `mcpServers` key

#### Scenario: Hook trust has not been granted
- **WHEN** a user installs the plugin and dismisses the hook trust prompt
- **THEN** the documented behavior is that no context is injected and disclosure uses the model-free fallback

#### Scenario: Marketplace source is resolved
- **WHEN** Codex resolves the repository marketplace entry
- **THEN** the local source path is `./plugins/codex` and the entry declares no `authentication` policy, because a hook
  plugin has nothing to authenticate

#### Scenario: Installation commands are followed
- **WHEN** a user installs the Codex plugin by following the documented commands
- **THEN** the commands are `codex plugin marketplace add <repository-or-plugins/codex-path>` followed by
  `codex plugin add ai-disclosure@quantumlab`

### Requirement: The Antigravity plugin keeps its manifests at the plugin root

The Antigravity package MUST place `plugin.json` and `hooks.json` directly at the plugin root, MUST declare
`"name": "ai-disclosure"` in `plugin.json`, MUST register `SessionStart` and `PreInvocation`, and MUST pass
`agy plugin validate --strict`.

#### Scenario: Plugin root is validated
- **WHEN** `agy plugin validate plugins/antigravity --strict` runs
- **THEN** validation passes with no error

#### Scenario: Hook manifest is nested
- **WHEN** `hooks.json` is placed anywhere other than the plugin root
- **THEN** validation fails and names the missing root manifest

#### Scenario: Plugin is installed from a local directory
- **WHEN** a user runs `agy plugin install <path to plugins/antigravity>`, or
  `agy plugin install ai-disclosure@<marketplace>` when the plugin is published through a marketplace
- **THEN** the plugin installs without a build step and injects context on the next session

#### Scenario: Documentation claims an unsupported install target
- **WHEN** the install documentation would tell a user to pass a `.zip` path or a GitHub URL to `agy plugin install`
- **THEN** that claim is rejected: in 1.5.26 `agy plugin install` accepts only a plugin directory or
  `<plugin>@<marketplace>`, and `.zip` files and repository URLs are accepted by `agy plugin validate` only

### Requirement: The Pi package installs from the repository root

The root `package.json` MUST expose the Pi extension and the skill directory through its `pi` field so that remote and
local installs both work, and the extension MUST NOT require registration beyond the manifest.

#### Scenario: Remote install
- **WHEN** a user runs `pi install git:github.com/QuantumGhost/ai-disclosure`
- **THEN** Pi loads the extension and the skill from the declared paths

#### Scenario: Local install
- **WHEN** a user runs `pi install . -l` in a checkout
- **THEN** Pi loads the same extension and skill

### Requirement: Install documentation covers every harness lifecycle

The project SHALL document install, verification, update, removal, hook trust, and fallback behavior for each of the
three harnesses, and MUST document that the retired hosted endpoint no longer exists.

#### Scenario: New user installs a package
- **WHEN** a user follows the documented flow for one harness
- **THEN** the user can verify that injected context appears and that removal unregisters the package

#### Scenario: Existing hosted user migrates
- **WHEN** a user of the retired hosted endpoint reads the documentation
- **THEN** the migration to a hook-based install is described without offering a compatibility shim

