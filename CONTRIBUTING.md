# Contributing

These guidelines apply to human and AI contributors. Read them before changing the repository.

## Development workflow

Use the OpenSpec workflow in `openspec/` to plan and manage changes.

## Language

Write all documentation and code comments in English.

## Testing

A test that performs no I/O is a unit test. Reading environment variables does not count as I/O for this
classification. Any test that performs other I/O, including file system, process, network, or database access, is
an integration test.

- Unit test coverage must be at least 90%.
- Integration test coverage must be at least 80%.

Coverage thresholds apply to line, branch, and function coverage. Store the raw coverage profiles in
`coverage/unit/` and `coverage/integration/`, then verify them with:

```bash
deno task coverage:unit
deno task coverage:integration
```

## Validation

Use Deno and run the relevant checks before submitting changes:

```bash
deno task fmt
deno task check
deno task test
```

Add or update tests when behavior changes.
