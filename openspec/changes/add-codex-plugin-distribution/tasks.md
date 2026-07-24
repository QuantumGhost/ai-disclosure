## 1. Resolve the hosted distribution boundary

- [x] 1.1 Select and verify `https://ai-disclosure.quantumlab.app/mcp` as the operator-controlled production endpoint
- [ ] 1.2 Deploy or confirm the production endpoint with `AUTH_MODE=none` and remove stale JWT configuration
- [ ] 1.3 Record the Codex version used to validate the minimal plugin, marketplace, and hosted `.mcp.json` schemas
- [ ] 1.4 Verify the selected Cloudflare edge controls and document the accepted public-endpoint abuse risk

## 2. Rename the public MCP contract

- [ ] 2.1 Rename the MCP `serverInfo.name` and client registration examples to `ai-disclosure`
- [ ] 2.2 Rename the tool to `get_current_coding_agent_model` without changing its input or response schema
- [ ] 2.3 Update tool titles, descriptions, skill instructions, smoke utilities, and tests to use the new operation name
- [ ] 2.4 Add an initialization and tool-discovery regression test for the exact server and tool names

## 3. Establish the Plugin distribution structure

- [ ] 3.1 Move the canonical disclosure policy to `skills/ai-disclosure/SKILL.md` and remove the legacy root copy
- [ ] 3.2 Add `.codex-plugin/plugin.json` declaring the skill collection and MCP manifest
- [ ] 3.3 Add `.mcp.json` with the `ai-disclosure` HTTP server and stable production URL
- [ ] 3.4 Add `.agents/plugins/marketplace.json` with an installable `ai-disclosure` plugin entry
- [ ] 3.5 Ensure the plugin contains no local command, application source path, Deno prerequisite, or bearer-token setting

## 4. Add automated distribution verification

- [ ] 4.1 Add manifest schema and reference tests for the plugin, marketplace, skill, and MCP declarations
- [ ] 4.2 Add tests that reject absolute paths, local commands, bearer-token settings, and provider-specific production URLs
- [ ] 4.3 Add a contract test that compares manifest names with the initialized MCP server and listed tools
- [ ] 4.4 Add a temporary-Codex-home plugin installation smoke task that does not modify the developer's configuration
- [ ] 4.5 Run hosted protocol and actual-Codex smoke verification without `MCP_AUTH_TOKEN`

## 5. Update documentation and migration guidance

- [ ] 5.1 Update README installation guidance to make Plugin plus hosted MCP the canonical zero-runtime path
- [ ] 5.2 Document plugin upgrade, removal, hosted unavailability fallback, and local stdio manual fallback
- [ ] 5.3 Update architecture documentation for the product-level server name and hosted Plugin composition boundary
- [ ] 5.4 Document the breaking rename from `coding-agent-model-context/get_coding_agent_model_context`
- [ ] 5.5 State that skill activation never installs a runtime, starts a process, downloads an executable, or modifies Codex configuration

## 6. Complete validation

- [ ] 6.1 Run `deno task fmt`, `deno task lint`, and `deno task check`
- [ ] 6.2 Run `deno task test`, `deno task coverage:unit`, and `deno task coverage:integration`
- [ ] 6.3 Run the isolated Codex Plugin installation smoke task and verify skill and MCP discovery
- [ ] 6.4 Query `get_current_coding_agent_model` through hosted and local transports and verify known, unknown, and unavailable behavior
- [ ] 6.5 Run strict OpenSpec validation and resolve all change-artifact errors
