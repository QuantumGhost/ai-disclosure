---
name: ai-disclosure
description: Add or update AI disclosure statements in commit messages, GitHub pull requests, and GitHub issues. Use when drafting or revising any of these artifacts, including replacing a model named in existing disclosure text.
---

# AI Disclosure Skill

When preparing a Pull Request, Issue, or commit message, add a concise AI disclosure statement if AI
materially helped draft, analyze, or implement the work.

Use disclosure to make two things clear:

1. AI helped draft or assist the work.
2. A human reviewed the result and is responsible for the final content.

## Resolve the model

Before writing or updating a disclosure that names a model, call the
`get_coding_agent_model_context` tool from the `coding-agent-model-context` MCP server.

- If the result includes a non-null `model`, use that value exactly wherever the disclosure names
  the model. Replace any stale or placeholder model already present in the text or trailer.
- If the tool is unavailable, fails, or returns a null `model`, do not infer a model from defaults,
  model families, repository files, or prior disclosure text. Use the model-free fallback for the
  artifact instead.
- Do not include the reasoning level in a disclosure unless the user explicitly requests it.

## Pull Request

At the beginning of the PR body, add an AI disclosure statement.

For PRs primarily drafted by AI:

```markdown
**AI disclosure**: This PR was primarily drafted with Codex using <model>. I have reviewed and
edited the final diff, and I am responsible for the content.
```

For PRs lightly assisted by AI:

```markdown
**AI disclosure**: This PR was AI-assisted with Codex using <model>. I have reviewed the final diff,
and I am responsible for the content.
```

## Issue body

At the beginning of the issue body, add an AI disclosure statement.

For issues drafted by AI:

```markdown
**AI disclosure**: This issue was drafted with Codex using <model>. I have reviewed the report, and
I am responsible for the content.
```

For issues where AI helped analyze the cause:

```markdown
**AI disclosure**: This issue was drafted and analyzed with Codex using <model>. I have reviewed the
analysis, and I am responsible for the content.
```

## Commit trailer

For commits involving material AI assistance, add this default trailer:

```markdown
Assisted-by: Codex:<model>
```

Replace `<model>` with the MCP result; never emit the placeholder literally.

## Model-free fallbacks

Use these forms only when model context cannot be resolved:

```markdown
**AI disclosure**: This PR was primarily drafted with Codex. I have reviewed and edited the final
diff, and I am responsible for the content.

**AI disclosure**: This issue was drafted with Codex. I have reviewed the report, and I am
responsible for the content.

Assisted-by: Codex
```

## Default disclosure

When the degree of AI involvement is unclear, choose the “primarily drafted” form for PRs and the
“drafted by AI” form for issues.
