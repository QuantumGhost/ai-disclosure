## Context

The repository contains an `ai-disclosure` skill and a Deno MCP application that reports the model and optional
reasoning effort explicitly supplied by Codex. The MCP application now supports both local stdio and stateless
Streamable HTTP. Hosted requests carry the relevant values in
`params._meta["x-codex-turn-metadata"]`, so hosted resolution no longer depends on local files or environment
fallbacks.

The original plugin design predates hosted support and packages a local Deno stdio process. That would require every
plugin user to install Deno, grant local filesystem and environment permissions, and resolve dependencies even though
the hosted path already satisfies the skill's normal request-scoped use case.

The current public names also describe the result as broad "model context". The service actually reports the current
coding-agent model selection plus optional reasoning effort for disclosure drafting. The plugin has not been
published and the only current user controls all clients, so the names can change atomically without a compatibility
period.

## Goals / Non-Goals

**Goals:**

- Distribute the skill and hosted MCP declaration as one versioned Codex Plugin.
- Require no local application checkout, Deno runtime, filesystem access, environment forwarding, or bearer token for
  normal plugin use.
- Use `ai-disclosure` as the product and MCP server identity.
- Use `get_current_coding_agent_model` as the precise public operation name.
- Preserve the existing response variants, client-supplied metadata trust boundary, and model-free fallback.
- Keep local stdio available as a separately configured offline and custom-provider fallback.
- Validate plugin installation and the MCP naming contract without modifying the developer's normal Codex home.

**Non-Goals:**

- Authenticate or attest the client-supplied model value.
- Add application-level rate limiting or multi-provider automatic failover.
- Remove local stdio or its file and environment fallback providers.
- Change disclosure wording or include reasoning effort unless the user explicitly requests it.
- Publish the plugin before a stable production hostname and operational policy are selected.

## Decisions

1. Use product identity for the server and operation identity for the tool.

   The plugin, MCP configuration key, and MCP `serverInfo.name` use `ai-disclosure`. The tool uses
   `get_current_coding_agent_model`. This separates the installable product from one capability and avoids implying
   that the service provides prompt context, repository context, context-window data, or an authenticated identity.

   Names such as `identity`, `provenance`, and `attestation` are rejected because the input is client-supplied and can
   be forged. `get_coding_agent_model_metadata` is accurate but less direct than the action the skill needs.

2. Preserve the existing wire data contract during the breaking name change.

   The request metadata key, normalized `known | unknown | unavailable` states, `model`, `reasoningLevel`, `source`,
   and `reason` fields remain unchanged. The local resource and fallback providers also retain their existing
   behavior. Only repository-owned public server and tool identifiers change.

   No compatibility alias is registered. The plugin is unpublished, the tool has one controlled user, and exposing
   two names would create duplicate tools and prolong an inaccurate contract.

3. Configure one hosted HTTP MCP server in the plugin.

   `.mcp.json` declares an HTTP server named `ai-disclosure` at
   `https://ai-disclosure.quantumlab.app/mcp`. It omits `bearer_token_env_var` because the selected production
   deployment uses `AUTH_MODE=none`. The plugin therefore does not launch a process or depend on
   installation-relative application source.

   The operator-controlled custom domain is the public contract rather than a `workers.dev` or `deno.net` hostname,
   so the runtime provider can change without republishing the plugin.

4. Keep local stdio outside the plugin installation boundary.

   Local stdio remains supported for offline use, local-only context providers, and manual fallback. Documentation
   provides an explicit `codex mcp add ... -- deno run ...` path, but plugin installation neither registers nor starts
   it. This keeps the default user experience remote and dependency-free without deleting the more capable local
   adapter.

5. Treat the hosted endpoint as an operational dependency with safe semantic fallback.

   If the endpoint is unavailable or returns no usable model value, the skill uses its existing model-free disclosure
   rather than guessing. The server remains stateless and processes only request-scoped data. The production operator
   must document that `AUTH_MODE=none` makes the endpoint public and must apply appropriate platform-level abuse
   controls before broad distribution.

6. Use `plugins/` as the isolated Plugin root and canonical distribution boundary.

   The canonical policy moves to `plugins/skills/ai-disclosure/SKILL.md`; no independently editable root copy
   remains. `plugins/.codex-plugin/plugin.json` references the colocated skill collection and
   `plugins/.mcp.json`, while `.agents/plugins/marketplace.json` uses the local source `./plugins`. The Plugin root
   contains exactly those three distribution files, which prevents Codex installation from copying repository
   source, ignored local configuration, dependencies, or coverage artifacts. Tests parse every manifest, verify the
   exact server and tool names, reject local commands and absolute paths, assert the complete file inventory, and
   run Codex installation with a temporary isolated home. Codex CLI `0.145.0` is the initial schema-validation
   baseline.

## Risks / Trade-offs

- [The hosted endpoint becomes a plugin availability dependency] -> Preserve the model-free fallback and verify the
  endpoint through protocol and Codex smoke tests before release.
- [`AUTH_MODE=none` exposes a public unauthenticated tool] -> Keep the tool read-only, retain request bounds and
  privacy controls, and apply operator-owned edge abuse controls before broad distribution.
- [The server and tool rename breaks existing local configuration] -> Update all controlled clients, examples, and
  tests atomically; no public migration window is required before release.
- [A hard-coded provider hostname would couple every installation to one runtime] -> Use an operator-controlled custom
  domain in the plugin manifest.
- [Hosted request metadata is forgeable] -> Continue treating it only as disclosure metadata and never as an
  authorization, billing, or entitlement signal.
- [Codex Plugin schemas may evolve] -> Use the smallest manifest field set demonstrated by the installed Codex
  version and validate it in an isolated smoke test.

## Migration Plan

1. Select and verify the stable production hostname and deploy the hosted endpoint with `AUTH_MODE=none`.
2. Rename the MCP server and tool across implementation, skill instructions, tests, smoke utilities, and docs.
3. Add the plugin and hosted MCP manifests under the isolated `plugins/` root and point the marketplace source at
   `./plugins`.
4. Move the skill to `plugins/skills/ai-disclosure/SKILL.md` and remove the legacy root copy.
5. Validate manifests, naming, hosted behavior, and isolated plugin installation.
6. Replace the current user's old MCP registration with the plugin installation.

Rollback removes the unpublished plugin manifests and restores the previous server/tool identifiers in the single
controlled client. No persistent data migration is involved.

## Operational Release Gate

The custom domain was observed behind the Cloudflare edge on 2026-07-24. The selected free boundary uses proxied
DNS and Cloudflare's automatic network-level DDoS protection together with the application's method, origin,
request-size, and timeout limits. It deliberately does not add Cloudflare Load Balancer, a gateway Worker, or an
application-level rate limiter. This leaves unauthenticated capacity abuse as an accepted residual risk. Before
publication, the operator must confirm that DNS proxying remains enabled and approve that risk explicitly.
