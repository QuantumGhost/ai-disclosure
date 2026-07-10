# AI Disclosure

This repository contains the `ai-disclosure` skill and a local MCP server that exposes the coding
agent model context visible to the current Codex runtime.

## MCP Server

The MCP server runs on Deno and uses stdio transport.

```bash
deno task mcp
```

Example Codex MCP configuration:

```toml
[mcp_servers.coding-agent-model-context]
command = "deno"
args = [
  "run",
  "--allow-env",
  "--allow-read",
  "/Users/qg/workspace/personal/ai-disclosure/src/main.ts",
]
```

The server exposes:

- Tool: `get_coding_agent_model_context`
- Resource: `context://coding-agent/model`

Both return the same normalized model context shape:

```json
{
	"status": "known",
	"model": "gpt-5-codex",
	"reasoningLevel": "high",
	"source": "env:CODEX_MODEL"
}
```

## Supported Context Inputs

The server reads context in this precedence order:

1. A configured JSON file path passed to the provider internally.
2. `CODEX_MODEL_CONTEXT_FILE`, containing a path to a JSON context file.
3. `CODEX_MODEL_CONTEXT`, containing a JSON object.
4. `CODEX_MODEL` and optional `CODEX_REASONING_LEVEL`.

Supported JSON field names:

- Model: `model`, `model_name`, `modelName`
- Reasoning level: `reasoningLevel`, `reasoning_level`, `reasoningEffort`, `reasoning_effort`

Example JSON context:

```json
{
	"model": "gpt-5-codex",
	"reasoning_level": "high"
}
```

## Unknown and Unavailable Results

The server does not infer missing disclosure data from defaults, model families, repository files,
or prior disclosure text.

If a model is present but reasoning level is missing, the server returns:

```json
{
	"status": "unknown",
	"model": "gpt-5-codex",
	"reasoningLevel": null,
	"source": "env:CODEX_MODEL",
	"reason": "Codex context did not include a reasoning level."
}
```

If no supported context source is available, the server returns:

```json
{
	"status": "unavailable",
	"model": null,
	"reasoningLevel": null,
	"source": "none",
	"reason": "No supported Codex model context source was available."
}
```

This server only provides a query capability. The `ai-disclosure` skill text is not automatically
rewritten by the server in this version.

## Development

```bash
deno task fmt
deno task check
deno task test
```
