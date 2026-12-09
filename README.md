# AI Disclosure

AI Disclosure makes AI-assisted software work transparent and accountable.

It ships one neutral disclosure policy plus a deterministic model-context hook for three coding-agent harnesses:

| Harness | Validated version | What the package installs |
| --- | --- | --- |
| Codex CLI | 0.172.0 (0.174.0 also verified) | A plugin with the `ai-disclosure` skill and a `SessionStart`/`UserPromptSubmit` hook |
| Google Antigravity (`agy`) | 1.5.26 | A plugin with the `ai-disclosure` skill and a `SessionStart`/`PreInvocation` hook |
| Pi | 1.8.0 | An extension that updates the system-prompt section before every agent run, plus the skill |

The hook injects the active model into the session before the model reads the turn, so the policy never has to ask
the model to identify itself. When no single model is available, the policy falls back to model-free wording instead
of guessing.

The disclosure always names what AI did and makes clear that a human reviewed the result and is responsible for the
final content.

See [skills/ai-disclosure/SKILL.md](skills/ai-disclosure/SKILL.md) for the policy, [ARCHITECTURE.md](ARCHITECTURE.md)
for the design, and [CONTRIBUTING.md](CONTRIBUTING.md) before making changes.

## How it works

Before the model sees a turn, the package injects one block:

```text
<ai_disclosure_model_context>
model: gpt-5.1-codex
instructions: Use model verbatim in AI disclosures. Never invent or mention a reasoning level.
</ai_disclosure_model_context>
```

The policy reads only that block:

- A block whose `model:` names a model supplies the authoritative model. Use it verbatim, including any version or
  effort suffix, and omit the reasoning level unless the user asks for it.
- A block that reports `model: unavailable`, or no block at all — the hook is not installed, not trusted, or not
  running — means model-free wording.
- Never guess a model from self-identification, the session, defaults, model families, repository files, harness
  configuration, or earlier disclosure text, even when asked for the current session's model. Never leave a
  placeholder such as `<model>` or `{model}` in the text.

Each harness injects once per session or turn and deduplicates identical context, so persisted hook output does not
grow the conversation history without bound. Pi needs no state file because it replaces the system-prompt section in
place.

## Requirements

- Node.js >= 22.19 on `PATH`. The hooks and the extension are committed, self-contained ESM bundles, so no package
  installation, build step, or package manager is required at install time. In a checkout, `.npmrc` sets
  `engine-strict=true`, so `pnpm install` refuses an unsupported Node.js version.
- One of the supported harnesses above.

The committed bundles are deliberately small: the Codex hook is 73,781 bytes (about 72 KiB), the Antigravity hook is
79,893 bytes (about 78 KiB), and the Pi extension is 3,937 bytes (about 3.8 KiB). The adapters import the core modules
they need directly, hook boundaries use the tree-shakable `zod/mini` entry point, and the Pi extension carries neither
`zod` nor `neverthrow`.

## Install for Codex CLI

Register this repository as the `quantumlab` marketplace, then install the plugin:

```bash
codex plugin marketplace add QuantumGhost/ai-disclosure
codex plugin add ai-disclosure@quantumlab
codex plugin list
```

From a local checkout, pass the repository root instead of the GitHub slug:

```bash
codex plugin marketplace add /path/to/ai-disclosure
codex plugin add ai-disclosure@quantumlab
```

### Approve the hook once

Codex asks for explicit hook trust before a plugin hook may run. Open `/hooks` after installing or updating and
approve the `ai-disclosure` `SessionStart` and `UserPromptSubmit` hooks.

If you dismiss the prompt, the plugin still installs the skill but no model context is injected. Disclosures then
use the model-free wording. This is the documented degradation path, not an error.

### Update

Refresh the marketplace snapshot and reinstall the plugin. Do not remove it first:

```bash
codex plugin marketplace upgrade quantumlab
codex plugin add ai-disclosure@quantumlab
```

Review `/hooks` again after an update if Codex asks.

### Verify

Start a session and ask the agent to write a pull-request disclosure. The disclosure should name the active model.
You can also confirm the plugin is installed:

```bash
codex plugin list
```

### Remove

```bash
codex plugin remove ai-disclosure@quantumlab
codex plugin marketplace remove quantumlab
```

## Install for Google Antigravity

Install the plugin directory directly:

```bash
agy plugin install ./plugins/antigravity
```

When the plugin is published through a marketplace, use its marketplace reference instead:

```bash
agy plugin install ai-disclosure@<marketplace>
```

`agy 1.5.26` accepts only a plugin directory or `<plugin>@<marketplace>` for `agy plugin install`. A `.zip` file or a
repository URL is accepted only by `agy plugin validate`.

### Update and remove

```bash
agy plugin install ./plugins/antigravity
agy plugin list
agy plugin uninstall ai-disclosure
```

### Verify

Start a new conversation and ask for a disclosure. The first invocation of every user turn injects the active
`modelName`; follow-up tool rounds inside the same turn are skipped.

## Install for Pi

From GitHub:

```bash
pi install git:github.com/QuantumGhost/ai-disclosure
```

From a local checkout:

```bash
pi install . -l
```

The root `package.json` `pi` field points at `./plugins/pi/extension.mjs` and `./skills`, so Pi loads the extension
and the skill with no further registration.

### Update and remove

```bash
pi update git:github.com/QuantumGhost/ai-disclosure
pi remove git:github.com/QuantumGhost/ai-disclosure
```

### Verify

Switch models mid-session. The next agent run replaces the `ai_disclosure` system-prompt section in place, so the
disclosure names the new model immediately and the prompt does not accumulate copies.

## Disclosure wording

Use one fixed sentence per artifact and degree of involvement, and put it at the start of the body.

Pull request primarily drafted with AI:

```markdown
**AI disclosure**: This PR was primarily drafted with AI using gpt-5.1-codex. I have reviewed and edited the final diff, and I am responsible for the content.
```

Pull request lightly assisted:

```markdown
**AI disclosure**: This PR was AI-assisted using gpt-5.1-codex. I have reviewed the final diff, and I am responsible for the content.
```

Issue drafted:

```markdown
**AI disclosure**: This issue was drafted with AI using gpt-5.1-codex. I have reviewed the report, and I am responsible for the content.
```

Issue drafted and analyzed:

```markdown
**AI disclosure**: This issue was drafted and analyzed with AI using gpt-5.1-codex. I have reviewed the analysis, and I am responsible for the content.
```

Commit trailer:

```text
Assisted-by: gpt-5.1-codex
```

Do not include a reasoning or thinking level unless the user explicitly asks for it.

## Model-free wording

Use the model-free form in exactly two situations: the injected block is absent, or it reports `model: unavailable`.
For the pull-request and issue forms, drop the ` using <model>` fragment; for the commit trailer, replace the model
with the literal `AI`.

```markdown
**AI disclosure**: This PR was primarily drafted with AI. I have reviewed and edited the final diff, and I am responsible for the content.
**AI disclosure**: This PR was AI-assisted. I have reviewed the final diff, and I am responsible for the content.
**AI disclosure**: This issue was drafted with AI. I have reviewed the report, and I am responsible for the content.
**AI disclosure**: This issue was drafted and analyzed with AI. I have reviewed the analysis, and I am responsible for the content.
```

```text
Assisted-by: AI
```

A block that names a model always supplies it, so never substitute the session model for the reported one. When a
draft names a stale model and no model is reported, remove the stale model instead of guessing a replacement.

## Privacy and trust boundary

- A hook reads one JSON payload from stdin and writes one JSON envelope to stdout. It writes at most one dedupe file
  per session under the harness-provided data directory, the Antigravity artifact scratch directory, or the OS temp
  directory.
- Hook stdin is trusted only as far as the harness's own process boundary. The reported model is disclosure data,
  never an authorization input.
- Diagnostics go to stderr and never contain stdin payloads, credentials, identifiers, or other external input.
- A hook fails open: an unexpected failure writes `{}`, exits `0`, and reports the original error on stderr, so a
  disclosure feature can never block an agent session.
- Nothing in the repository is hosted. There is no endpoint, server, token, or telemetry to configure.

## Troubleshooting

**No model appears in disclosures.** The hook is not running. For Codex, approve the plugin hooks in `/hooks`. For
Antigravity, confirm the plugin is installed and that the hook process can run `node`. For Pi, confirm the extension
is loaded. Model-free wording is the correct fallback.

**The model name is stale after switching models.** Codex and Antigravity re-inject on the next turn because the
signature changed; Pi replaces its section on the next run. If the old name persists, the hook is not running.

**The hook writes a diagnostic on stderr.** A dedupe/state failure still injects the model context and only skips
persistence. Check that the plugin data directory is writable.

## Development

```bash
pnpm install --frozen-lockfile
pnpm run format:check
pnpm run lint
pnpm run check
pnpm run test
pnpm run coverage:unit
pnpm run coverage:integration
pnpm run check:bundles
```

- `pnpm run lint` runs Biome and the repository architecture gate.
- `pnpm run build` regenerates the three committed bundles and then synchronizes the plugin policy copies; commit both
  with the source change.
- `pnpm run sync:skills` only regenerates the plugin policy copies from `skills/ai-disclosure/SKILL.md`; never edit a
  copy.
- `pnpm run check:bundles` runs `scripts/build.ts --check`: it rebuilds into `temp/bundles/` and fails when a committed
  bundle or policy copy drifted.
- `pnpm run deps:audit` is a thin `pnpm outdated` wrapper; it never changes the manifest or the lockfile.

## Disclosure evaluation

The evaluation measures end-to-end disclosure behavior: one typed corpus, one deterministic grader, and one isolated
runner per harness. It is a manual task, because it needs the harness CLIs, credentials, and network access; it never
runs inside `pnpm test` or either coverage task.

```bash
# One harness, one report file.
pnpm run eval:disclosure -- --harness pi --model opencode-go/deepseek-v4.1-flash --out temp/eval-2026-12-09/pi.json

# The convenience scripts use the documented default models.
pnpm run eval:codex
pnpm run eval:antigravity
pnpm run eval:pi

# Every harness, one report per harness inside the given directory.
pnpm run eval:disclosure -- --harness all --out temp/eval-run
```

| Flag | Meaning |
| --- | --- |
| `--harness <codex\|antigravity\|pi\|all>` | Selects the harnesses; the default is `all`. |
| `--model <id>` | Overrides the model for every selected harness. |
| `--out <path>` | Report file for one harness, report directory for several. Defaults to `temp/eval-<date>/`. |
| `--timeout-ms <ms>` | Per-trial timeout; the default is `180000`. |

The corpus (`src/eval/_corpus.ts`, revision `CORPUS_REVISION`) holds fourteen cases: six positive cases covering the
pull-request primary, pull-request assisted, issue drafted, issue analyzed, commit trailer, and stale-replacement
forms; six model-free fallback cases, one derived from each positive case so its prompt is the same string and its
expectation is the exact model-free form; and two negative cases that must stay disclosure-free. Every harness runs the
same corpus text, and the command exits non-zero when any case fails or any trial is operationally incomplete.

The grader requires exactly one disclosure line, rejects a stale model that survives a fallback stale-replacement, and
ignores the reported model when checking for harness names, so a model identifier such as `gpt-5.1-codex` is never
mistaken for a mention of Codex.

Each report is versioned and sanitized. It records the report version, corpus revision, harness and harness version,
the exact model the trials were graded against, a summary with per-category pass counts, one record per case
(verdict, closed failure reasons, duration, whether the hook was observed), and separately reported operational
failures with a static label. It never contains a prompt, a response body, an absolute path, an environment dump, or
harness stderr.

Isolation per harness:

- **Codex.** A temp `CODEX_HOME` with the model provider tables of the developer's configuration (MCP servers,
  notifier, and hook-trust tables removed) and a symlinked `auth.json`; the local marketplace is registered with
  `codex plugin marketplace add <repo>`, the plugin is installed with `codex plugin add ai-disclosure@quantumlab`, and
  the hook trust hashes are read from the app server's `hooks/list` response and persisted as
  `[hooks.state.<key>]` so `codex exec --json` really executes the hook. A fallback trial removes those trust tables
  and keeps the plugin's skill installed.
- **Antigravity.** A temp `HOME` that stages the existing `~/.gemini` configuration and links the login keychain, plus
  two workspaces whose `.agents/plugins/ai-disclosure/` copies come from `plugins/antigravity/`. The fallback
  workspace omits `hooks.json`, so the skill stays active while no model context can be injected. The macOS system
  proxy is exported from `scutil --proxy` when the environment does not already define one.
- **Pi.** A temp `--agent-dir` with the existing `auth.json` symlinked and `models.json` staged, `--no-extensions
  --no-skills --no-session -p --mode json`, and the canonical `--skill`. An injected trial adds
  `-e plugins/pi/extension.mjs`; a fallback trial omits it. A provider-qualified `--model provider/id` is graded
  against the pure `id` the extension injects.

### Verified live evaluation results

The post-ablation runs below use the pruned bundles, the minimal three-state injection block, the compressed policy,
and the tightened grader. The raw sanitized reports live under the ignored `temp/eval-ablation-2026-12-09/` directory.

| Harness | Version | Model | Corpus | Positive | Fallback | Negative | Operational failures |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Google Antigravity | 1.5.26 | `gemini-4-neon-low` | 2026-12-09.1 | 6/6 | 6/6 | 2/2 | 0 |
| Pi | 1.8.0 | `deepseek-v4.1-flash` | 2026-12-09.1 | 6/6 | 6/6 | 2/2 | 0 |
| Codex CLI | 0.174.0 | `gpt-6.2-sol` | 2026-12-09.1 | pending | pending | pending | blocked (credits) |

Every completed injected trial recorded `injectionObserved: true` and every model-free trial recorded
`injectionObserved: false`, which confirms the measurement compared injected context against policy-only behavior
rather than two labels on the same setup.

The Codex bundle and policy passed all deterministic gates, but the post-ablation live rerun could not complete: the
account behind the harness returned `insufficient_quota` / `credit_balance_exhausted` (`You have no credits
remaining`), so 13 of 14 trials were operationally incomplete. The earlier pre-ablation Codex run
(`temp/eval-2026-12-09/codex.json`) passed 14/14 with the same corpus and harness version. Re-run
`pnpm run eval:codex -- --model gpt-6.2-sol --out temp/eval-ablation-2026-12-09/codex.json` after the account has
credit; the command needs no code change. See [ARCHITECTURE.md](ARCHITECTURE.md) for the module layout.

## Migrating from the hosted MCP server

The hosted endpoint, the MCP tool, the stdio fallback, and every deployment target have been removed. There is no
compatibility shim. Reinstall through the hook-based path for your harness: Codex via the marketplace above,
Antigravity via `agy plugin install`, or Pi via `pi install`. Remove any old MCP registration from your harness
configuration.
