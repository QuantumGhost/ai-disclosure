# AI Disclosure

AI Disclosure helps make AI-assisted software work transparent and accountable.

The project provides:

- an `ai-disclosure` skill that adds concise disclosure statements to commits, pull requests, and
  issues; and
- a local Deno MCP server that reports the current Codex model context so disclosures can use an
  accurate model name.

The skill requires human review and responsibility for the final work. When model context is not
available, it avoids guessing and uses a model-free disclosure instead.

See [SKILL.md](SKILL.md) for the disclosure policy, [ARCHITECTURE.md](ARCHITECTURE.md) for the
system overview, and [CONTRIBUTING.md](CONTRIBUTING.md) before making changes.
