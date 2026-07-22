# Architecture

AI Disclosure combines a policy skill with a small MCP server. The skill defines when and how an AI
contribution should be disclosed. The server supplies the current Codex model context so the skill
can name the model accurately without relying on hard-coded values.

```mermaid
flowchart LR
	R[Codex runtime context] --> C[Context provider]
	C --> M[Normalized ModelContext]
	M --> S[MCP tool and resource]
	S --> K[ai-disclosure skill]
	K --> D[Commit, PR, or issue disclosure]
```

## Components

- `SKILL.md` contains the disclosure workflow and fallback behavior.
- `src/context.ts` reads and validates model context from a JSON file or environment variables. It
  normalizes the result as known, unknown, or unavailable and never guesses missing values.
- `src/server.ts` publishes that normalized context through the `get_coding_agent_model_context`
  tool and `context://coding-agent/model` resource.
- `src/main.ts` starts the Deno MCP server over standard input and output.

## Runtime flow

The context provider checks an explicit file argument first, followed by `CODEX_MODEL_CONTEXT_FILE`,
`CODEX_MODEL_CONTEXT`, and finally `CODEX_MODEL` with an optional `CODEX_REASONING_LEVEL`. The first
available source is validated and converted into a `ModelContext` that includes its status and
source.

The MCP tool and resource expose the same result. The skill queries the tool when a disclosure needs
a model name. If no model is available, the skill uses model-free wording instead of inferring one.

The skill and server remain separate: the server reports context, while the skill decides how to
write disclosure text.
