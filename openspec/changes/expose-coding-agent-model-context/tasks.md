## 1. Project Setup

- [ ] 1.1 Add Deno project configuration with `check`, `test`, `fmt`, and MCP server startup tasks
- [ ] 1.2 Add MCP protocol dependency and any validation dependency required by the selected input validation approach
- [ ] 1.3 Create source structure that separates the MCP server adapter, context provider, normalizer, and tests

## 2. Context Parsing

- [ ] 2.1 Define the model context output type with availability/status, model, reasoningLevel, source, and reason fields
- [ ] 2.2 Implement Codex context JSON parsing from a configured JSON file path
- [ ] 2.3 Use Zod for static known-shape input validation when validation is needed
- [ ] 2.4 Use a JSON Schema validation library if runtime-discovered JSON Schema validation is needed
- [ ] 2.5 Implement environment variable provider support for Codex model context
- [ ] 2.6 Implement provider precedence and unknown/unavailable fallback without inferring data from defaults or prior disclosure text

## 3. MCP Server

- [ ] 3.1 Implement the Deno stdio MCP server entry point
- [ ] 3.2 Register the `get_coding_agent_model_context` tool and return the normalized model context result
- [ ] 3.3 Preserve context source and unknown/unavailable reason fields in tool output for caller auditability
- [ ] 3.4 Optionally add a read-only MCP resource with the same semantics as the tool output

## 4. Verification

- [ ] 4.1 Add fixtures for complete model+reasoning context, model-only context, missing context, and unrecognized fields
- [ ] 4.2 Add parser/provider unit tests that verify missing model or reasoning level values are not guessed
- [ ] 4.3 Add validation tests for the chosen Zod or JSON Schema validation paths
- [ ] 4.4 Add a server startup or protocol-level smoke test that confirms the stdio MCP server starts under Deno
- [ ] 4.5 Run `deno fmt`, `deno check`, and `deno test`

## 5. Documentation

- [ ] 5.1 Document the Codex MCP configuration example and server startup command
- [ ] 5.2 Document supported context JSON/env input formats and unknown/unavailable return semantics
- [ ] 5.3 Update `ai-disclosure` usage notes to clarify that this change provides query capability only and does not automatically rewrite disclosure text
