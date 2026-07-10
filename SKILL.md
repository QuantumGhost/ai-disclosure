---
name: ai-disclosure
description: Load this skill when creating commits, opening issues, or opening pull requests on GitHub.
---

# AI Disclosure Skill

When preparing a Pull Request, Issue, or commit message, add a concise AI disclosure statement if AI
materially helped draft, analyze, or implement the work.

Use disclosure to make two things clear:

1. AI helped draft or assist the work.
2. A human reviewed the result and is responsible for the final content.

## Pull Request

At the beginning of the PR body, add an AI disclosure statement.

For PRs primarily drafted by AI:

```markdown
**AI disclosure**: This PR was primarily drafted with Codex using GPT-5.4. I have reviewed and
edited the final diff, and I am responsible for the content.
```

For PRs lightly assisted by AI:

```markdown
**AI disclosure**: This PR was AI-assisted with Codex using GPT-5.4. I have reviewed the final diff,
and I am responsible for the content.
```

## Issue body

At the beginning of the issue body, add an AI disclosure statement.

For issues drafted by AI:

```markdown
**AI disclosure**: This issue was drafted with Codex using GPT-5.4. I have reviewed the report, and
I am responsible for the content.
```

For issues where AI helped analyze the cause:

```markdown
**AI disclosure**: This issue was drafted and analyzed with Codex using GPT-5.4. I have reviewed the
analysis, and I am responsible for the content.
```

## Commit trailer

For commits involving material AI assistance, add this default trailer:

```markdown
Assisted-by: Codex:GPT-5.4
```

## Default disclosure

When the degree of AI involvement is unclear, choose the “primarily drafted” form for PRs and the
“drafted by AI” form for issues.

## Model context MCP server

This repository also provides a Deno-based MCP server that can query the Codex model context visible
to the current coding agent runtime.

Use the MCP query result as context for future disclosure improvements, but do not assume this
server automatically rewrites the disclosure text. This version only exposes model context through
MCP.
