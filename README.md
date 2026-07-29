# AI Disclosure

AI Disclosure helps make AI-assisted software work transparent and accountable.

The project provides:

- a versioned Codex Plugin that installs the `ai-disclosure` skill and hosted MCP declaration together; and
- a portable MCP server that reports the current Codex model so disclosures can use an accurate model name.

The skill requires human review and responsibility for the final work. When model context is not available, it
avoids guessing and uses a model-free disclosure instead.

See [plugins/skills/ai-disclosure/SKILL.md](plugins/skills/ai-disclosure/SKILL.md) for the disclosure policy,
[ARCHITECTURE.md](ARCHITECTURE.md) for the system design, and [CONTRIBUTING.md](CONTRIBUTING.md) before making
changes.

## Install the Codex Plugin

Codex CLI 0.146.0 is the validated baseline. Register this repository as the `quantumlab` marketplace and install
the Plugin:

```bash
codex plugin marketplace add QuantumGhost/ai-disclosure
codex plugin add ai-disclosure@quantumlab
codex plugin list
codex mcp list
```

The Plugin installs the skill and the hosted `ai-disclosure` MCP declaration as one versioned unit. It requires no
local Deno runtime, application checkout, bearer token, or background process. The MCP configuration uses the
stable endpoint `https://ai-disclosure.quantumlab.app/mcp`; provider-specific `workers.dev` and `deno.net`
hostnames are deliberately excluded from the installed contract.

Plugin installation is the only operation that registers these components. Merely discovering or activating the
skill never installs a runtime, starts a process, downloads an executable, or modifies Codex configuration.

### Upgrade

Codex CLI 0.145.0 has no direct Plugin update command. Refresh the Git marketplace snapshot, then reinstall the
Plugin as one unit:

```bash
codex plugin marketplace upgrade quantumlab
codex plugin remove ai-disclosure@quantumlab
codex plugin add ai-disclosure@quantumlab
```

### Remove

Remove the installed Plugin, then optionally remove its Marketplace registration:

```bash
codex plugin remove ai-disclosure@quantumlab
codex plugin marketplace remove quantumlab
```

If the hosted endpoint is unavailable or returns no usable model, disclosure generation must not infer a model. Use
the model-free wording defined by the skill. The [local stdio fallback](#local-stdio-fallback) remains available
for offline operation and local-only providers, but the Plugin does not install or configure it.

## Current-model MCP server

The server identity is `ai-disclosure` and it exposes `get_current_coding_agent_model`. The result is normalized
into one of three states:

- `known`: both the model and reasoning effort are available;
- `unknown`: the model is available but reasoning effort is not; or
- `unavailable`: no supported explicit model source is available.

Hosted and local stdio modes share the same tool and response contract. Both accept MCP `2026-07-28` and supported
initialization-based 2025 clients. Hosted mode is stateless Streamable HTTP and exposes only the tool. Local stdio
also exposes the `context://coding-agent/model` resource and supports local file and environment fallbacks. Codex
CLI 0.146.0 currently uses the initialization-based compatibility path.

## Register the hosted server manually

Plugin installation is preferred. To register the production endpoint without the Plugin, add the same
unauthenticated Streamable HTTP server directly:

```bash
codex mcp add ai-disclosure \
	--url "https://ai-disclosure.quantumlab.app/mcp"
codex mcp list
```

Do not add `--bearer-token-env-var`: the production deployment intentionally uses `AUTH_MODE=none`. Restart the
Codex client after changing persistent MCP configuration. The CLI, IDE extension, and ChatGPT desktop Codex client
share the same Codex MCP configuration on a host.

## Hosted HTTP contract

| Path       | Method                    | Authentication | Purpose                                                 |
| ---------- | ------------------------- | -------------- | ------------------------------------------------------- |
| `/mcp`     | `POST`                    | Configured     | Stateless Streamable HTTP MCP requests                  |
| `/mcp`     | `GET`, `DELETE`, or other | Not dispatched | Returns `405 Method Not Allowed`                        |
| `/healthz` | `GET`                     | None           | Process health; returns `{"status":"ok"}`               |
| `/readyz`  | `GET`                     | None           | Request-handler readiness; returns `{"status":"ready"}` |

The health endpoints expose no model context and do not dispatch MCP methods. Readiness currently indicates that
the handler is running and its startup configuration was valid; it is not a deep dependency check.

Each MCP POST creates fresh protocol state and closes it without issuing `MCP-Session-Id`. Modern `2026-07-28`
requests are self-contained, require `MCP-Protocol-Version` and `Mcp-Method` headers plus `Mcp-Name` for named
operations, and receive direct JSON responses. Initialization-based clients use the SDK-native stateless legacy
response framing, which Codex consumes as SSE. Neither path depends on process affinity or an earlier initialize
request reaching the same runtime instance.

The endpoint accepts exactly one JSON-RPC request or notification per POST. Any top-level JSON array is rejected
with JSON-RPC code `-32600` before MCP dispatch, so no batch element executes in either protocol era.

## Run hosted mode locally

JWT authentication is enabled by default. Configure the exact issuer and a dedicated HS256 secret that encodes to
at least 32 bytes:

```bash
export AUTH_MODE=jwt
export JWT_ISSUER="https://local-issuer.example"
export JWT_SECRET="$(openssl rand -hex 32)"
deno run --allow-env --allow-net main.ts serve
```

`deno task mcp:http` is an optional development alias for the same command.

Issue a short-lived compact JWT with the same issuer and secret in an operator-controlled shell, then run the
protocol smoke test:

```bash
export MCP_AUTH_TOKEN="$(deno eval --allow-env '
import { SignJWT } from "jose";
const issuer = Deno.env.get("JWT_ISSUER");
const secretValue = Deno.env.get("JWT_SECRET");
if (issuer === undefined || secretValue === undefined) {
  throw new Error("JWT_ISSUER and JWT_SECRET are required to issue a token.");
}
const secret = new TextEncoder().encode(secretValue);
console.log(await new SignJWT({})
  .setProtectedHeader({ alg: "HS256" })
  .setIssuer(issuer)
  .setExpirationTime("5m")
  .sign(secret));
')"
export MCP_SMOKE_URL="http://127.0.0.1:8000/mcp"
deno task smoke:hosted
```

For a trusted environment with authentication enforced outside the application, start explicit none mode instead:

```bash
export AUTH_MODE=none
unset JWT_ISSUER JWT_SECRET MCP_AUTH_TOKEN
deno run --allow-env --allow-net main.ts serve
```

`AUTH_MODE=none` exposes `/mcp` without access authentication. For this read-only public service, that risk is
accepted only with explicit operator review: requests remain size- and time-bounded, browser origins are rejected
by default, model metadata is never trusted for authorization, and the Cloudflare proxy boundary should retain DDoS
and bot controls. There is no application-level quota, authenticated caller identity, or cost isolation, so abuse
can still consume platform capacity. The default local listener is `0.0.0.0:8000`.

The smoke runner negotiates MCP `2026-07-28` and verifies modern discovery, deterministic tool listing, known,
unknown, and unavailable model context, concurrent request isolation, absent session headers, and discovery and
tool-call latency thresholds.

## Hosted runtime configuration

All three hosted modes use the same validated application configuration. Deno Deploy and self-hosted Deno read
environment variables; Cloudflare Workers maps bindings with the same names.

| Name                     | Required/default       | Validation and behavior                                                                                                                   |
| ------------------------ | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_MODE`              | `jwt`                  | `jwt` or `none`; every other value is rejected                                                                                            |
| `JWT_ISSUER`             | Required in `jwt` mode | Exact expected `iss` claim; non-empty and without surrounding whitespace                                                                  |
| `JWT_SECRET`             | Required in `jwt` mode | Dedicated HS256 secret without surrounding whitespace; must encode to at least 32 bytes                                                   |
| `MCP_ALLOWED_ORIGINS`    | Empty                  | Comma-separated HTTP(S) origins; an empty value rejects every request that carries `Origin` while allowing non-browser clients without it |
| `MCP_MAX_REQUEST_BYTES`  | `65536`                | Integer from 1,024 through 1,048,576 bytes                                                                                                |
| `MCP_REQUEST_TIMEOUT_MS` | `5000`                 | Integer from 100 through 30,000 milliseconds                                                                                              |
| `MCP_TELEMETRY_ENABLED`  | `true`                 | `true` or `false`; controls sanitized application events                                                                                  |

JWT mode accepts only HS256 tokens signed with `JWT_SECRET`, with an `iss` claim exactly equal to `JWT_ISSUER` and
a numeric future `exp` claim. A `sub` claim is optional and is not consumed. None mode neither requires nor
validates JWT settings and does not inspect the `Authorization` header.

The application intentionally provides no rate limiting. The removed in-memory limiter could not enforce a
consistent policy across independent serverless instances. Deployments that need request quotas must enforce them
at a suitable external boundary until identity, consistency, storage, and platform ownership are designed in a
separate OpenSpec change.

Self-hosted listener settings are deliberately separate from application policy:

| Name       | Default   | Purpose                      |
| ---------- | --------- | ---------------------------- |
| `MCP_HOST` | `0.0.0.0` | Native Deno listener address |
| `PORT`     | `8000`    | Native Deno listener port    |

## Deploy

### Deno Deploy

The repository deployment configuration selects `serverless.ts` as the runtime entry point and records the
`quantumghost/ai-disclosure-mcp` target. The module starts managed `Deno.serve` only when Deno Deploy executes it
as the main module; importing it does not create a listener.

The production application must set `AUTH_MODE=none` explicitly and remove stale `JWT_ISSUER` and `JWT_SECRET`
values. The deployment wrapper still requires the target values explicitly so CI and local publication select the
same production application:

```bash
export DENO_DEPLOY_ORG=quantumghost
export DENO_DEPLOY_APP=ai-disclosure-mcp
deno task deploy:deno
```

The deployment task requires `DENO_DEPLOY_ORG`, `DENO_DEPLOY_APP`, and `DENO_DEPLOY_TOKEN`, then waits for the
production revision. The hosted deployment workflow reads the organization and application from repository
variables with the same names. Keep environment files containing runtime values outside version control.

### Cloudflare Workers

The committed Worker configuration sets `AUTH_MODE=none`; no JWT secret is required. Before publication, verify
that stale `JWT_ISSUER` and `JWT_SECRET` secrets are absent from the selected Worker, then deploy only after
operator approval:

```bash
export CLOUDFLARE_WORKER_NAME=example-worker
deno task deploy:cloudflare
```

The deployment task requires `CLOUDFLARE_WORKER_NAME`, `CLOUDFLARE_ACCOUNT_ID`, and `CLOUDFLARE_API_TOKEN`. The
hosted deployment workflow reads the Worker name from a repository variable with the same name. Non-secret runtime
defaults live in `wrangler.jsonc`. The deploy task intentionally materializes npm dependencies with
`--node-modules-dir=auto` so Wrangler can bundle modules referenced through the Deno import map.

`ai-disclosure.quantumlab.app` is the public contract. Keep it as a proxied Cloudflare DNS record targeting the
selected active runtime; changing between Deno Deploy and Cloudflare Workers must not require a Plugin update. This
design does not require Cloudflare Load Balancer or a gateway Worker.

A live probe on 2026-07-24 confirmed the custom domain is served through the Cloudflare edge. The selected free
boundary is proxied DNS with Cloudflare's automatic network-level DDoS protection plus the application's method,
origin, body-size, and timeout limits. There is no paid Load Balancer, gateway Worker, authenticated identity, or
consistent per-caller rate limit. Publication therefore accepts residual capacity-abuse risk and requires an
operator to confirm that DNS proxying remains enabled.

### Self-hosted Deno

Build and run the supported container with a secret environment file:

```bash
docker build --tag ai-disclosure-mcp:local .
docker run --rm --name ai-disclosure-mcp \
	--env-file /etc/ai-disclosure-mcp/environment \
	--publish 127.0.0.1:8000:8000 \
	ai-disclosure-mcp:local
```

The image runs `main.ts serve`, uses an unprivileged user, and checks `/readyz` through its container health check.

For a host service, install `deploy/systemd/ai-disclosure-mcp.service` and create a dedicated `ai-disclosure-mcp`
user. Store runtime values in `/etc/ai-disclosure-mcp/environment`, owned by root and readable only by the service
account. The unit sends `SIGTERM`, waits up to 15 seconds, and the Deno entry point shuts down its listener
gracefully.

Put the service behind an HTTPS reverse proxy. `deploy/caddy/Caddyfile` terminates TLS and proxies to
`127.0.0.1:8000`; set `AI_DISCLOSURE_MCP_DOMAIN` in Caddy's service environment. Do not expose the native listener
directly to an untrusted network, place JWTs or secrets in command-line arguments, or commit secret environment
files.

## Local stdio fallback

Local stdio remains a supported long-term mode for offline operation, local-only context, or custom fallback
providers. Register the repository entry point directly:

```bash
codex mcp add ai-disclosure -- \
	deno run --allow-env --allow-read /absolute/path/to/ai-disclosure/main.ts
```

The no-argument command remains backward compatible. `main.ts stdio` selects the same mode explicitly, and
`deno task mcp` is an optional alias for the explicit command.

Without request metadata, stdio checks sources in this order:

1. an explicit context file supplied by the embedding application;
2. `CODEX_MODEL_CONTEXT_FILE`;
3. JSON in `CODEX_MODEL_CONTEXT`; and
4. `CODEX_MODEL` with optional `CODEX_REASONING_LEVEL`.

Request metadata takes precedence when present. Unsupported or missing values produce an unknown or unavailable
result rather than an inferred model.

## Privacy and trust boundary

Codex attaches model context to `tools/call` under `params._meta["x-codex-turn-metadata"]`. That object may contain
session, thread, sandbox, workspace, Git, or other fields beyond `model` and `reasoning_effort`.

The hosted server treats the entire object as sensitive, client-supplied, and untrusted. It validates the object
and projects only `model` and optional `reasoning_effort` for the lifetime of the request. It does not persist the
request body or complete metadata, and it does not use the supplied values for authentication, authorization,
billing, quotas, or policy decisions. In optional JWT deployments, a bearer JWT authenticates access to the
service; it does not prove that a reported model value is genuine or that the caller is Codex. The public
production endpoint performs no caller authentication.

Application telemetry is limited to MCP method category, outcome, latency, and normalized availability. It excludes
authorization values, request bodies, raw model names, complete metadata, session and thread identifiers, workspace
paths, Git remotes, and commit hashes.

Infrastructure logging must preserve the same boundary:

- disable request and response body capture;
- redact or exclude `Authorization`, cookies, and query values that could contain credentials;
- avoid exporting raw headers or full MCP payloads to traces, analytics, or error reports;
- restrict access to operational logs and use the shortest practical retention period; and
- disable platform log sinks that cannot enforce these exclusions.

The provided Caddy configuration discards access logs. Deno Deploy and Cloudflare operators must review
platform-level access logging, tracing, log drains, and retention separately from the application's sanitized JSON
telemetry.

## Verification results

The following protocol measurements were recorded on 2026-07-23 with 20 samples per mode. The regression thresholds
are 5,000 ms for cold initialize, 2,000 ms for initialize p95, and 2,000 ms for tool-call p95.

| Mode               | Cold initialize | Initialize p50 / p95 |       Tool p50 / p95 |
| ------------------ | --------------: | -------------------: | -------------------: |
| Self-hosted Deno   |       13.626 ms |     0.667 / 3.237 ms |     0.797 / 1.935 ms |
| Deno Deploy        |      346.508 ms | 333.597 / 384.484 ms | 334.032 / 402.713 ms |
| Cloudflare Workers |      141.768 ms | 123.553 / 131.581 ms | 132.418 / 158.588 ms |

All modes passed known, unknown, unavailable, concurrent isolation, and absent-session-header scenarios. Isolated
real-Codex smoke tests used Codex CLI 0.145.0 with `gpt-5.6-sol` and high reasoning effort. End-to-end client
durations were 19,262.709 ms for self-hosted Deno, 25,535.788 ms for Deno Deploy, and 27,300.418 ms for Cloudflare
Workers. Self-hosted `SIGTERM` shutdown and restart both exited successfully with status 0.

Actual-Codex concurrency was audited with two isolated clients and a local barrier. Client B started after client A
reached its first `tools/call`; the barrier then released both requests together and observed two upstream tool
calls in flight. Client-specific model markers remained isolated across known and unknown responses, while
unavailable responses remained model-free. End-to-end audit durations were 39,589.593 ms for self-hosted Deno,
52,300.127 ms for Deno Deploy, and 47,453.776 ms for Cloudflare Workers. The audit explicitly supplied `http_proxy`
and `https_proxy` to both Codex clients.

The Codex smoke runner uses `temp/codex`, `--ephemeral`, `--ignore-user-config`, `--ignore-rules`, and a read-only
sandbox. It never changes the developer's normal Codex home. `temp/codex/auth.json` is a sensitive local
prerequisite and must never be inspected, shared, or committed.

## Autonomous tool-selection evaluation

The explicit model-context selection evaluation measures whether Codex autonomously chooses
`get_current_coding_agent_model` from natural-language intent. It does not name the tool in positive prompts and
does not grade response prose. The existing `smoke:codex` task remains a protocol and metadata-propagation check
whose prompt deliberately forces the tool call; its output is not autonomous-selection evidence.

The evaluator requires the isolated Codex authentication file at `temp/codex/auth.json`. Copy or create that file
through the normal Codex login flow without inspecting, sharing, or committing it. Configure an explicit endpoint
and model matrix:

```bash
export MODEL_CONTEXT_EVAL_URL="https://ai-disclosure.quantumlab.app/mcp"
export MODEL_CONTEXT_EVAL_MATRIX='[
  {"model":"gpt-5.6-sol","reasoningEffort":"high"},
  {"model":"gpt-5.6-terra","reasoningEffort":"medium"}
]'
export MODEL_CONTEXT_EVAL_TRIALS="1"
export MODEL_CONTEXT_EVAL_TIMEOUT_MS="120000"
export MODEL_CONTEXT_EVAL_TOOL_EXPOSURE="deferred"
deno task eval:model-context-tool-selection > temp/model-context-selection-report.json
```

The configuration boundary accepts these values:

| Name                               | Required/default | Validation and behavior                                                       |
| ---------------------------------- | ---------------- | ----------------------------------------------------------------------------- |
| `MODEL_CONTEXT_EVAL_URL`           | Required         | HTTP(S) Streamable HTTP MCP endpoint; discovery runs before model inference   |
| `MODEL_CONTEXT_EVAL_AUTH_TOKEN`    | Optional         | Bearer credential passed only through the isolated target MCP configuration   |
| `MODEL_CONTEXT_EVAL_MATRIX`        | Required         | JSON array of 1–8 unique non-empty `model` and `reasoningEffort` pairs        |
| `MODEL_CONTEXT_EVAL_TRIALS`        | `1`              | Integer from 1 through 10                                                     |
| `MODEL_CONTEXT_EVAL_CODEX_BIN`     | `codex`          | Codex executable without surrounding whitespace                               |
| `MODEL_CONTEXT_EVAL_TIMEOUT_MS`    | `120000`         | Per-trial timeout in milliseconds, from 1,000 through 600,000                 |
| `MODEL_CONTEXT_EVAL_TOOL_EXPOSURE` | `deferred`       | `deferred` for normal tool search or `direct` for direct description exposure |

The committed task grants process permission only to `codex`. A custom `MODEL_CONTEXT_EVAL_CODEX_BIN` requires a
manual `deno run` invocation whose `--allow-run` value names that executable. Every trial uses a fresh ephemeral
session, ignores user configuration and repository rules, runs in a read-only sandbox, inherits only a small
process-environment allowlist, and exposes only the evaluation MCP server. The optional bearer value, complete
environment, prompts, and stderr are excluded from reports and expected-failure diagnostics.

The versioned JSON report contains the corpus revision, target origin, discovered tool title, description, input
schema and annotations, configured model matrix, trial count, timeout and tool exposure, per-trial
case/model/reasoning identity, target call and valid-result counts, strict classifications, sanitized operational
failures, aggregate and per-model confusion matrices, recall, precision, false-positive rate, and call-count
distributions. Operational failures are excluded from selection denominators but make the run unsuccessful. A
positive case passes strictly only with exactly one completed valid target call; a negative case passes only with
zero target calls.

Evaluation cost scales as `corpus cases × model configurations × trials`. Discovery is performed before inference
to catch missing tools and stale metadata without model cost. Compare baseline and candidate reports only when the
corpus revision, complete model matrix, reasoning efforts, and trial count are identical. Keep reports under the
ignored `temp/` directory or another non-source evidence store; they can contain model identifiers and endpoint
origins even though credentials are excluded.

Codex 0.145 normally defers MCP tools behind its internal tool-search transition for the evaluated models. The
stable `codex exec --json` stream does not expose that internal transition, so a discovery preflight proves that
Codex fetched a descriptor but not that its description appeared in the first model request. Set
`MODEL_CONTEXT_EVAL_TOOL_EXPOSURE=direct` to configure only the isolated evaluation namespace as directly
model-visible and measure description selection after removing that discovery gate. Direct exposure is a causal
control, not Codex's default product behavior.

Never redirect a follow-up run onto an existing evidence file. Create a new, previously absent directory and write
its baseline and candidate reports there. Existing `temp/model-context-selection-baseline.json`,
`temp/model-context-selection-candidate.json`, and `temp/model-context-selection-candidate-mandatory.json` files
are historical evidence and must remain unchanged.

### Current model-selection limitation

The `model-context-selection-v1` evaluation run on 2026-07-28 used one trial for each case with `gpt-5.4/high`,
`gpt-5.5/high`, `gpt-5.6-sol/high`, and `gpt-5.6-terra/medium`. The original return-oriented metadata selected the
tool once across 32 observed positive cases. The final intent-oriented description selected it zero times across
the same 32 positive cases, including after the description alone was strengthened to make current-turn identity
resolution mandatory. Neither candidate produced a false positive. The final run completed 51 of 52 trials and
recorded one `gpt-5.4/high` timeout on the repository-configuration boundary case.

A forced-call control using the same isolated Codex home, `gpt-5.6-sol/high` configuration, MCP injection, and
local candidate endpoint completed one target call with a valid structured result. Discovery and server logs also
confirmed that every natural-language trial received the advertised tool metadata. This isolates the remaining
failure to autonomous tool-selection behavior in the evaluated Codex models rather than MCP reachability, metadata
discovery, or the response contract. Description-only metadata cannot currently guarantee selection for these
self-identification prompts; workflows that must name the model continue to call the tool explicitly as required by
the AI disclosure skill.

## Troubleshooting

- `401 Authentication required`: confirm the bearer value is a non-expired HS256 JWT with the configured issuer and
  signature. `JWT_SECRET` belongs only on the server or issuer; the client receives only the compact JWT.
- `403 Origin is not allowed`: remove an unintended browser `Origin` header or add its normalized HTTP(S) origin to
  `MCP_ALLOWED_ORIGINS`.
- `413 Request body is too large`: keep the MCP payload within `MCP_MAX_REQUEST_BYTES`; do not raise the limit
  without reviewing abuse and memory risk.
- `405 Method Not Allowed` on `/mcp`: expected for GET and DELETE; use POST with Streamable HTTP.
- Deno Deploy serves stdio or fails during warming: inspect the application-level build configuration. An existing
  application setting can override `deno.jsonc`; set its runtime entrypoint to `serverless.ts` and redeploy.
- Wrangler cannot resolve MCP SDK or Zod imports: use the committed `deploy:cloudflare` task. A bare
  `wrangler deploy` does not consume Deno's import map unless the npm modules are materialized.
- Health succeeds but MCP fails: health endpoints intentionally bypass MCP authentication and only confirm handler
  availability; test `/mcp` with the protocol smoke runner.

## Migrate from static-token authentication

The server no longer accepts `MCP_AUTH_TOKEN` as hosted configuration. Choose one migration path:

1. Keep access authentication by using the default `AUTH_MODE=jwt`, provisioning `JWT_ISSUER` and a dedicated
   secret-managed `JWT_SECRET`, issuing time-bounded HS256 JWTs, and replacing each client's previous static token
   with an issued compact JWT.
2. Set `AUTH_MODE=none` explicitly for an intentionally public or externally protected endpoint. Remove server-side
   JWT settings, omit client bearer configuration, and accept that the application cannot identify or quota
   callers.

Remove obsolete application limiter settings from deployment configuration. Existing stale values are ignored, but
they no longer provide any protection. If migration must be rolled back, restore the previous application version
and its protected server-side `MCP_AUTH_TOKEN`, then restore matching client credentials; do not reuse `JWT_SECRET`
as the old static token.

## Roll back hosted registration

The hosted service stores no user or session state, so rollback requires no data migration:

```bash
codex mcp remove ai-disclosure
codex mcp add ai-disclosure -- \
	deno run --allow-env --allow-read /absolute/path/to/ai-disclosure/main.ts
```

Restart Codex and confirm the stdio server with `codex mcp list`. Removing or disabling a hosted deployment can
happen independently after clients have returned to stdio.

The previous unpublished contract used the server name `coding-agent-model-context` and tool name
`get_coding_agent_model_context`. Remove that registration before installing this Plugin. There is no compatibility
alias: the replacement contract is `ai-disclosure/get_current_coding_agent_model`, while the response JSON shape
and model-free fallback remain unchanged.

## Development

Use Deno for validation:

```bash
deno task fmt
deno task check
deno task test
deno task coverage:unit
deno task coverage:integration
```

Raw coverage profiles are stored in `coverage/unit/` and `coverage/integration/`. Unit line, branch, and function
coverage must each remain at least 90%; integration coverage must remain at least 80%.

Direct dependency version intent is centralized in the `deno.jsonc` import map and named tasks, including the
Wrangler executable task. Compatible ranges express reviewed direct-dependency policy, while `deno.lock` records
the exact reproducible resolution. To check registries for newer stable releases without changing either file, run:

```bash
deno task deps:outdated
```

The freshness audit requires network access and is intentionally separate from deterministic formatting, checking,
testing, and coverage tasks. It combines Deno's import-map audit with a focused Wrangler task audit and reports
only; dependency updates and lockfile regeneration remain explicit reviewed changes.

## Entrypoint migration

The repository exposes exactly two root-level TypeScript program files:

- `main.ts` for long-lived Deno process startup (`stdio` and `serve`); and
- `serverless.ts` for Deno Deploy and Cloudflare Workers.

Custom commands that previously invoked `hosted.ts` must use `main.ts serve`. Custom Cloudflare definitions that
previously referenced `cloudflare/worker.ts` must use `serverless.ts`. Application modules, tests, runtime
adapters, and smoke utilities live under `src/`; adding another root-level TypeScript runtime module is
unsupported.
