## Context

The repository currently defines the `ai-disclosure` skill, which documents how PRs, issues, and
commit trailers should disclose Codex and model usage. The model name and reasoning level are still
manually embedded in that disclosure text. This change adds a local MCP server so coding agents can
query the model context that is visible from their current runtime.

The first version targets Codex only and uses Deno as the runtime. Outside MCP protocol support and
validation libraries, implementation code should favor Deno built-in APIs or Deno standard library
for file access, environment handling, JSON parsing, CLI handling, and tests.

## Goals / Non-Goals

**Goals:**

- Provide a Deno-based MCP server that exposes the current coding agent model and reasoning level.
- Read model context from Codex hook/context inputs and return a normalized structured result.
- Return explicit unknown or unavailable states when context is missing or fields are not
  recognized.
- Keep the parsing boundary testable so later changes can wire this capability into disclosure
  generation.

**Non-Goals:**

- Support non-Codex coding agent runtimes.
- Query model provider APIs, remote telemetry, session history, or infer values automatically.
- Modify existing disclosure text generation in the first version.
- Introduce third-party runtime or framework dependencies unrelated to MCP protocol support or input
  validation.

## Decisions

1. Use stdio transport for the MCP server.

   MCP clients commonly launch local servers as subprocesses. Stdio avoids HTTP lifecycle
   management, port allocation, and authentication concerns. HTTP/SSE transport remains an
   alternative, but it expands the security and operational surface without helping the
   first-version local context use case.

2. Read context through a small provider abstraction.

   The implementation should separate model context parsing from the MCP adapter. Providers can read
   from environment variables, a configured context JSON file path, or another Codex-injected
   payload source. The MCP tool/resource depends only on the normalized provider result. This keeps
   Codex field mapping isolated and easy to test with fixtures.

3. Distinguish known, unknown, and unavailable results explicitly.

   The result should include `model`, `reasoningLevel`, `source`, and availability/status fields. If
   Codex context does not provide a value, the server MUST return an unknown or unavailable status
   with a reason. It MUST NOT fall back to static disclosure defaults or infer reasoning level from
   a model family.

4. Prefer purpose-built validation libraries when validation is needed.

   If the input shape is static and known ahead of time, the implementation should prefer Zod for
   validation and typed parsing. If the input must be validated against a JSON Schema discovered at
   runtime, the implementation should prefer a JSON Schema validation library. For non-validation
   helper code, continue to use Deno built-in APIs or Deno standard library.

5. Expose one stable query capability in the first version.

   The implementation should provide a `get_coding_agent_model_context` tool. A read-only resource
   may also be added if it helps MCP client ergonomics, but it must expose the same semantic result
   as the tool.

## Risks / Trade-offs

- Codex hook/context field names may change -> Keep field mapping inside providers and cover known
  payloads with fixtures.
- The MCP server may only see a startup snapshot of context -> Define the first version as reporting
  the current context visible to the server process, not live cross-session synchronization.
- Reasoning level may be hidden by the runtime -> Return unknown or unavailable instead of
  fabricating disclosure data.
- Validation dependencies can erode the Deno-first boundary -> Allow Zod or JSON Schema validators
  only for validation needs; keep other helper logic on Deno built-in APIs or Deno standard library.

## Migration Plan

1. Add Deno project files, the MCP server entry point, context providers, normalizer, and parser
   tests.
2. Document Codex MCP configuration and how hook/context data should be made visible to the server.
3. Keep the existing `ai-disclosure` skill text unchanged; a later change can decide whether
   disclosure generation should call this MCP capability.
4. Rollback only requires removing the new Deno/MCP files and configuration. No persistent data
   migration is involved.

## Open Questions

- Which Codex hook/context field names are stable enough for model and reasoning level should be
  confirmed with implementation fixtures.
- Whether to expose a read-only MCP resource depends on target MCP client ergonomics; the tool is
  mandatory for the first version.
