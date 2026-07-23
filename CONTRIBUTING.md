# Contributing

These guidelines apply to human and AI contributors. Read them before changing the repository.

## Development workflow

Use the OpenSpec workflow in `openspec/` to plan and manage changes.

## Language

Write all documentation and code comments in English.

## TypeScript type safety

Keep external data at the repository boundary and convert it to a concrete internal structure before propagation.
An external boundary includes HTTP and MCP input, decoded JSON, runtime bindings, environment or platform
callbacks, third-party SDK values, and fixture-controlled text that is parsed at runtime.

- Do not use explicit `any` or the lowercase TypeScript `object` type. This restriction does not apply to
  `z.object(...)` or runtime checks such as `typeof value === "object"`.
- Do not use `as Type`, angle-bracket assertions, or non-null assertions to override inferred types. Use runtime
  validation, control-flow narrowing, `satisfies`, discriminated unions, or explicit typed construction instead.
- `as const` is allowed when it only preserves literal information.
- Use `unknown` only for a value entering directly from an external system. Its first semantic use must be a
  concrete Zod `parse` or `safeParse` call, and only the schema output may enter application, smoke, or test logic.
- Name concrete boundary schemas with the `Schema` suffix so the repository lint rules can recognize immediate
  validation. Do not use `z.unknown()` or propagate `Record<string, unknown>` as an internal model.
- Validate every `JSON.parse()` and `Response.json()` result with a specific schema before property access or
  cross-function propagation. Keep repository-owned JSON-RPC fixtures inferred or give them a concrete named type.
- Do not suppress these rules with Deno lint-ignore or TypeScript checker-ignore comments. Fix the boundary or type
  model instead.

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
deno task lint
deno task check
deno task test
deno task coverage:unit
deno task coverage:integration
```

Add or update tests when behavior changes. Run the applicable coverage tasks after their corresponding test suites
have produced raw profiles.
