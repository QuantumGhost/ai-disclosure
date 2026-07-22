# Contributing

These guidelines apply to human and AI contributors. Read them before changing the repository.

## Development workflow

Use the OpenSpec workflow in `openspec/` to plan and manage changes.

## Language

Write all documentation and code comments in English.

## Validation

Use Deno and run the relevant checks before submitting changes:

```bash
deno task fmt
deno task check
deno task test
```

Add or update tests when behavior changes.
