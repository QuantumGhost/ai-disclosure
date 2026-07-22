# Contributing

These guidelines apply to human and AI contributors. Read them before changing the repository.

## Development

Use Deno and run the relevant checks before submitting changes:

```bash
deno task fmt
deno task check
deno task test
```

Keep TypeScript and JSON tab-indented, double-quoted, and within the configured 100-character line
width. Preserve existing dependencies and patterns unless a change clearly requires otherwise.

## Project boundaries

- Keep the disclosure policy in `SKILL.md` separate from the MCP server implementation in `src/`.
- Never infer missing model or reasoning data. Return an explicit unknown or unavailable result.
- Add or update tests when behavior changes.
- Follow the OpenSpec workflow in `openspec/` for specification-driven changes.
