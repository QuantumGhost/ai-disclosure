# AI Disclosure

AI Disclosure helps make AI-assisted software work transparent and accountable.

The project provides:

- an `ai-disclosure` skill that adds concise disclosure statements to commits, pull requests, and issues; and
- a Deno MCP server that reports the current Codex model context so disclosures can use an accurate model name.

The skill requires human review and responsibility for the final work. When model context is not available, it
avoids guessing and uses a model-free disclosure instead.

See [SKILL.md](SKILL.md) for the disclosure policy, [ARCHITECTURE.md](ARCHITECTURE.md) for the system design, and
[CONTRIBUTING.md](CONTRIBUTING.md) before making changes.

## Model-context MCP server

The server exposes `get_coding_agent_model_context`. The result is normalized into one of three states:

- `known`: both the model and reasoning effort are available;
- `unknown`: the model is available but reasoning effort is not; or
- `unavailable`: no supported explicit model source is available.

Hosted and local stdio modes share the same tool and response contract. Hosted mode is stateless Streamable HTTP
and exposes only the tool. Local stdio also exposes the `context://coding-agent/model` resource and supports local
file and environment fallbacks.

## Register a hosted server directly with Codex

Hosted access requires HTTPS and a bearer token. Obtain the MCP URL and token from the service operator, then make
the token available to the process that starts Codex:

```bash
export MCP_AUTH_TOKEN="replace-with-an-operator-issued-token"
export MCP_SERVER_URL="https://mcp.example.com/mcp"

codex mcp add ai-disclosure-model-context \
	--url "$MCP_SERVER_URL" \
	--bearer-token-env-var MCP_AUTH_TOKEN
codex mcp list
```

Restart the Codex client after changing persistent MCP configuration. The CLI, IDE extension, and ChatGPT desktop
Codex client share the same Codex MCP configuration on a host.

The repository's current non-production verification deployments are:

- Deno Deploy: `https://ai-disclosure-mcp.quantumghost.deno.net/mcp`
- Cloudflare Workers: `https://ai-disclosure-mcp.qg.workers.dev/mcp`

They require the matching operator-managed bearer token and do not carry a production availability commitment.

## Hosted HTTP contract

| Path       | Method                    | Authentication | Purpose                                                 |
| ---------- | ------------------------- | -------------- | ------------------------------------------------------- |
| `/mcp`     | `POST`                    | Bearer token   | Stateless Streamable HTTP MCP requests                  |
| `/mcp`     | `GET`, `DELETE`, or other | Not dispatched | Returns `405 Method Not Allowed`                        |
| `/healthz` | `GET`                     | None           | Process health; returns `{"status":"ok"}`               |
| `/readyz`  | `GET`                     | None           | Request-handler readiness; returns `{"status":"ready"}` |

The health endpoints expose no model context and do not dispatch MCP methods. Readiness currently indicates that
the handler is running and its startup configuration was valid; it is not a deep dependency check.

Each MCP POST creates fresh protocol state, returns a direct JSON response, and closes it without issuing
`MCP-Session-Id` or maintaining a standalone SSE stream. Calls do not depend on process affinity or an earlier
initialize request reaching the same runtime instance.

## Run hosted mode locally

`MCP_AUTH_TOKEN` is required and must contain at least 32 characters without surrounding whitespace.

```bash
export MCP_AUTH_TOKEN="$(openssl rand -hex 32)"
deno run --allow-env --allow-net main.ts serve
```

`deno task mcp:http` is an optional development alias for the same command.

The default listener is `0.0.0.0:8000`. In another shell, run the protocol smoke test:

```bash
export MCP_AUTH_TOKEN="the-same-token-used-by-the-server"
export MCP_SMOKE_URL="http://127.0.0.1:8000/mcp"
deno task smoke:hosted
```

The smoke runner verifies health, known, unknown, and unavailable model context, concurrent request isolation,
absent session headers, and latency thresholds.

## Hosted runtime configuration

All three hosted modes use the same validated application configuration. Deno Deploy and self-hosted Deno read
environment variables; Cloudflare Workers maps bindings with the same names.

| Name                       | Required/default | Validation and behavior                                                                                                                   |
| -------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `MCP_AUTH_TOKEN`           | Required         | At least 32 characters; stored only as a runtime secret                                                                                   |
| `MCP_ALLOWED_ORIGINS`      | Empty            | Comma-separated HTTP(S) origins; an empty value rejects every request that carries `Origin` while allowing non-browser clients without it |
| `MCP_MAX_REQUEST_BYTES`    | `65536`          | Integer from 1,024 through 1,048,576 bytes                                                                                                |
| `MCP_REQUEST_TIMEOUT_MS`   | `5000`           | Integer from 100 through 30,000 milliseconds                                                                                              |
| `MCP_RATE_LIMIT_REQUESTS`  | `60`             | Integer from 1 through 10,000 requests per window                                                                                         |
| `MCP_RATE_LIMIT_WINDOW_MS` | `60000`          | Integer from 1,000 through 3,600,000 milliseconds                                                                                         |
| `MCP_TELEMETRY_ENABLED`    | `true`           | `true` or `false`; controls sanitized application events                                                                                  |

The built-in fixed-window limiter is local to a runtime instance and keys requests by the digest of the
authenticated token. Deployments that require a globally consistent quota should inject a platform-backed limiter
through the shared capability boundary.

Self-hosted listener settings are deliberately separate from application policy:

| Name       | Default   | Purpose                      |
| ---------- | --------- | ---------------------------- |
| `MCP_HOST` | `0.0.0.0` | Native Deno listener address |
| `PORT`     | `8000`    | Native Deno listener port    |

## Deploy

### Deno Deploy

Deno Deploy is the canonical hosted runtime. The repository deployment configuration selects `serverless.ts` as the
runtime entry point. The module starts managed `Deno.serve` only when Deno Deploy executes it as the main module;
importing it does not create a listener.

Provision `MCP_AUTH_TOKEN` and any non-default runtime values as application environment secrets. Configure the
deployment target and provide a Deno Deploy token through the environment before deploying:

```bash
export DENO_DEPLOY_ORG=example-org
export DENO_DEPLOY_APP=example-app
deno task deploy:deno
```

The deployment task requires `DENO_DEPLOY_ORG`, `DENO_DEPLOY_APP`, and `DENO_DEPLOY_TOKEN`, then waits for the
production revision. The hosted deployment workflow reads the organization and application from repository
variables with the same names. Keep environment files containing runtime values outside version control.

### Cloudflare Workers

Configure the Worker target, provision the bearer token as a Workers secret, then deploy the committed Worker
configuration:

```bash
export CLOUDFLARE_WORKER_NAME=example-worker
deno run --node-modules-dir=auto -A npm:wrangler@^4.33.2 \
	secret put MCP_AUTH_TOKEN --name "$CLOUDFLARE_WORKER_NAME" --config wrangler.jsonc
deno task deploy:cloudflare
```

The deployment task requires `CLOUDFLARE_WORKER_NAME`, `CLOUDFLARE_ACCOUNT_ID`, and `CLOUDFLARE_API_TOKEN`. The
hosted deployment workflow reads the Worker name from a repository variable with the same name. Non-secret runtime
defaults live in `wrangler.jsonc`. The deploy task intentionally materializes npm dependencies with
`--node-modules-dir=auto` so Wrangler can bundle modules referenced through the Deno import map.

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
directly to an untrusted network, place tokens in command-line arguments, or commit secret environment files.

## Local stdio fallback

Local stdio remains a supported long-term mode for offline operation, local-only context, or custom fallback
providers. Register the repository entry point directly:

```bash
codex mcp add ai-disclosure-model-context -- \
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
billing, quotas, or policy decisions. A bearer token authenticates access to the service; it does not prove that a
reported model value is genuine or that the caller is Codex.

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

## Troubleshooting

- `401 Authentication required`: confirm the server secret and the environment variable named by
  `--bearer-token-env-var` contain the same token, and restart Codex after exporting it.
- `403 Origin is not allowed`: remove an unintended browser `Origin` header or add its normalized HTTP(S) origin to
  `MCP_ALLOWED_ORIGINS`.
- `413 Request body is too large`: keep the MCP payload within `MCP_MAX_REQUEST_BYTES`; do not raise the limit
  without reviewing abuse and memory risk.
- `429 Request rate limit exceeded`: wait for `Retry-After` or adjust the configured window after reviewing the
  intended trust boundary.
- `405 Method Not Allowed` on `/mcp`: expected for GET and DELETE; use POST with Streamable HTTP.
- Deno Deploy serves stdio or fails during warming: inspect the application-level build configuration. An existing
  application setting can override `deno.jsonc`; set its runtime entrypoint to `serverless.ts` and redeploy.
- Wrangler cannot resolve MCP SDK or Zod imports: use the committed `deploy:cloudflare` task. A bare
  `wrangler deploy` does not consume Deno's import map unless the npm modules are materialized.
- Health succeeds but MCP fails: health endpoints intentionally bypass MCP authentication and only confirm handler
  availability; test `/mcp` with the protocol smoke runner.

## Roll back hosted registration

The hosted service stores no user or session state, so rollback requires no data migration:

```bash
codex mcp remove ai-disclosure-model-context
codex mcp add ai-disclosure-model-context -- \
	deno run --allow-env --allow-read /absolute/path/to/ai-disclosure/main.ts
```

Restart Codex and confirm the stdio server with `codex mcp list`. Removing or disabling a hosted deployment can
happen independently after clients have returned to stdio.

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

## Entrypoint migration

The repository exposes exactly two root-level TypeScript program files:

- `main.ts` for long-lived Deno process startup (`stdio` and `serve`); and
- `serverless.ts` for Deno Deploy and Cloudflare Workers.

Custom commands that previously invoked `hosted.ts` must use `main.ts serve`. Custom Cloudflare definitions that
previously referenced `cloudflare/worker.ts` must use `serverless.ts`. Application modules, tests, runtime
adapters, and smoke utilities live under `src/`; adding another root-level TypeScript runtime module is
unsupported.
