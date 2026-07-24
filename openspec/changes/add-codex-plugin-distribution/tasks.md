## 1. Resolve the hosted distribution boundary

- [x] 1.1 Select and verify `https://ai-disclosure.quantumlab.app/mcp` as the operator-controlled production endpoint
- [x] 1.2 Deploy or confirm the production endpoint with `AUTH_MODE=none` and remove stale JWT configuration
- [x] 1.3 Record the Codex version used to validate the minimal plugin, marketplace, and hosted `.mcp.json` schemas
- [x] 1.4 Verify the selected Cloudflare edge controls and document the accepted public-endpoint abuse risk

## 2. Rename the public MCP contract

- [x] 2.1 Rename the MCP `serverInfo.name` and client registration examples to `ai-disclosure`
- [x] 2.2 Rename the tool to `get_current_coding_agent_model` without changing its input or response schema
- [x] 2.3 Update tool titles, descriptions, skill instructions, smoke utilities, and tests to use the new operation name
- [x] 2.4 Add an initialization and tool-discovery regression test for the exact server and tool names

## 3. Establish the Plugin distribution structure

- [x] 3.1 Move the canonical disclosure policy to `plugins/skills/ai-disclosure/SKILL.md` and remove the legacy root copy
- [x] 3.2 Add `plugins/.codex-plugin/plugin.json` declaring the skill collection and MCP manifest
- [x] 3.3 Add `plugins/.mcp.json` with the `ai-disclosure` HTTP server and stable production URL
- [x] 3.4 Add `.agents/plugins/marketplace.json` with an installable `ai-disclosure` entry sourced from `./plugins`
- [x] 3.5 Ensure the isolated Plugin root contains only the manifest, MCP declaration, and canonical skill, with no local command, application source path, Deno prerequisite, or bearer-token setting

## 4. Add automated distribution verification

- [x] 4.1 Add manifest schema and reference tests for the plugin, marketplace, skill, and MCP declarations
- [x] 4.2 Add tests that reject absolute paths, local commands, bearer-token settings, and provider-specific production URLs
- [x] 4.3 Add a contract test that compares manifest names with the initialized MCP server and listed tools
- [x] 4.4 Add a temporary-Codex-home plugin installation smoke task that does not modify the developer's configuration
- [x] 4.5 Run hosted protocol and actual-Codex smoke verification without `MCP_AUTH_TOKEN`

## 5. Update documentation and migration guidance

- [x] 5.1 Update README installation guidance to make Plugin plus hosted MCP the canonical zero-runtime path
- [x] 5.2 Document plugin upgrade, removal, hosted unavailability fallback, and local stdio manual fallback
- [x] 5.3 Update architecture documentation for the product-level server name and hosted Plugin composition boundary
- [x] 5.4 Document the breaking rename from `coding-agent-model-context/get_coding_agent_model_context`
- [x] 5.5 State that skill activation never installs a runtime, starts a process, downloads an executable, or modifies Codex configuration

## 6. Complete validation

- [x] 6.1 Run `deno task fmt`, `deno task lint`, and `deno task check`
- [x] 6.2 Run `deno task test`, `deno task coverage:unit`, and `deno task coverage:integration`
- [x] 6.3 Run the isolated Codex Plugin installation smoke task and verify skill and MCP discovery
- [x] 6.4 Query `get_current_coding_agent_model` through hosted and local transports and verify known, unknown, and unavailable behavior
- [x] 6.5 Run strict OpenSpec validation and resolve all change-artifact errors
