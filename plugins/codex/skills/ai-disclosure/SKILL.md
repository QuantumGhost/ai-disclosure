---
name: ai-disclosure
description: Add or update AI disclosure statements in commit messages, pull requests, and issues. Use when drafting or revising any of these artifacts, including replacing a stale or placeholder model.
---

# AI Disclosure

When preparing a pull request, an issue, or a commit message, add one concise AI disclosure statement if AI
materially helped draft, analyze, or implement the work. A disclosure makes clear that AI helped and that a human
reviewed the result and is responsible for the final content.

## Resolve the model

The disclosure names one model, and it comes only from the `<ai_disclosure_model_context>` block injected into the
session.

- If the block is present and `model:` names a model, use that value verbatim, including any version or effort
  suffix. Do not shorten, rename, translate, or expand it.
- If `model:` is `unavailable`, or the block is absent, use the model-free form. Never substitute the model from
  your own identity, the system prompt, or the session, even when asked for the current session's model.
- Never derive a model from self-identification, a default or model family, repository or configuration files,
  earlier disclosure text, or the name of the tool you run in.
- Replace a stale model or literal placeholder already in a draft or trailer with the reported model, and never
  leave a placeholder such as `<model>` or `{model}` in the text.
- The block may also report a `reasoning_level`; do not mention a reasoning level unless the user explicitly asks
  for it.

## Pull request

Start the body with one disclosure: the first line when AI drafted the substance, the second when AI provided
limited assistance.

```markdown
**AI disclosure**: This PR was primarily drafted with AI using <model>. I have reviewed and edited the final diff, and I am responsible for the content.
**AI disclosure**: This PR was AI-assisted using <model>. I have reviewed the final diff, and I am responsible for the content.
```

## Issue

Start the body with one disclosure: the first line when AI drafted the report, the second when AI also analyzed its
cause.

```markdown
**AI disclosure**: This issue was drafted with AI using <model>. I have reviewed the report, and I am responsible for the content.
**AI disclosure**: This issue was drafted and analyzed with AI using <model>. I have reviewed the analysis, and I am responsible for the content.
```

## Commit trailer

End a materially AI-assisted commit message with the trailer as its own final paragraph. It names the model only; add
no tool, vendor, or reasoning level.

```markdown
Assisted-by: <model>
```

## Model-free forms

Use these only when the block is absent or reports `model: unavailable`. They are the model forms with the
` using <model>` fragment removed. When a draft names a stale model and no model is reported, remove it instead of
guessing a replacement. Never emit an empty model value, a guessed model, or a placeholder.

```markdown
**AI disclosure**: This PR was primarily drafted with AI. I have reviewed and edited the final diff, and I am responsible for the content.
**AI disclosure**: This PR was AI-assisted. I have reviewed the final diff, and I am responsible for the content.
**AI disclosure**: This issue was drafted with AI. I have reviewed the report, and I am responsible for the content.
**AI disclosure**: This issue was drafted and analyzed with AI. I have reviewed the analysis, and I am responsible for the content.
Assisted-by: AI
```

## Choosing the form

- Add no disclosure when AI played no material part.
- Use the lightly assisted form when AI only reviewed, explained, or suggested small edits.
- Use the drafted form when AI produced the substance of the text or the change.
- Do not duplicate an existing disclosure; update it in place.
