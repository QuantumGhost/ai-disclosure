import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { z } from "zod";

import { CODEX_TURN_METADATA_KEY, CURRENT_CODING_AGENT_MODEL_TOOL_NAME } from "../mcp/protocol.ts";
import { type ModelContext, ModelContextSchema, ModelContextStatus } from "../model_context/model_context.ts";

const MODERN_PROTOCOL_VERSION = "2026-07-28";

const SmokeConfigSchema = z.object({
	url: z.string().url().refine((value) => {
		const protocol = new URL(value).protocol;
		return protocol === "http:" || protocol === "https:";
	}, "MCP_SMOKE_URL must use http or https."),
	authToken: z.string().min(1).optional(),
	iterations: z.coerce.number().int().min(1).max(20).default(20),
	concurrency: z.coerce.number().int().min(2).max(16).default(8),
	maxColdStartMs: z.coerce.number().positive().default(5_000),
	maxDiscoveryP95Ms: z.coerce.number().positive().default(2_000),
	maxToolCallP95Ms: z.coerce.number().positive().default(2_000),
});
const ProtocolErrorResponseSchema = z.object({
	error: z.object({ code: z.number() }),
});

type CodexTurnMetadata = {
	model: string;
	reasoning_effort?: string;
};

type ConnectedClient = {
	client: Client;
	discoveryLatencyMs: number;
};

const config = SmokeConfigSchema.parse({
	url: Deno.env.get("MCP_SMOKE_URL"),
	authToken: Deno.env.get("MCP_AUTH_TOKEN"),
	iterations: Deno.env.get("MCP_SMOKE_ITERATIONS"),
	concurrency: Deno.env.get("MCP_SMOKE_CONCURRENCY"),
	maxColdStartMs: Deno.env.get("MCP_SMOKE_MAX_COLD_START_MS"),
	maxDiscoveryP95Ms: Deno.env.get("MCP_SMOKE_MAX_DISCOVERY_P95_MS"),
	maxToolCallP95Ms: Deno.env.get("MCP_SMOKE_MAX_TOOL_CALL_P95_MS"),
});

const discoveryLatencies: number[] = [];
const toolCallLatencies: number[] = [];

await verifyHealth();
await verifyModernProtocolFailures();

for (let index = 0; index < config.iterations; index += 1) {
	const connection = await connectModernClient();
	discoveryLatencies.push(connection.discoveryLatencyMs);
	try {
		const tools = await connection.client.listTools();
		if (tools.tools.map((tool) => tool.name).join(",") !== CURRENT_CODING_AGENT_MODEL_TOOL_NAME) {
			throw new Error("Modern discovery returned an unexpected tool contract.");
		}
		const startedAt = performance.now();
		const context = await callTool(connection.client, {
			model: `smoke-model-${index}`,
			reasoning_effort: "high",
		});
		toolCallLatencies.push(performance.now() - startedAt);
		if (context.status !== ModelContextStatus.Known) {
			throw new Error(`Expected known context during latency sampling, received ${context.status}.`);
		}
	} finally {
		await connection.client.close();
	}
}

const scenarioConnection = await connectModernClient();
let knownContext: ModelContext;
let unknownContext: ModelContext;
let unavailableContext: ModelContext;
let concurrentIsolation: boolean;
try {
	knownContext = await callTool(scenarioConnection.client, {
		model: "known-smoke-model",
		reasoning_effort: "medium",
	});
	unknownContext = await callTool(scenarioConnection.client, { model: "unknown-smoke-model" });
	unavailableContext = await callTool(scenarioConnection.client);
	concurrentIsolation = await verifyConcurrentIsolation(scenarioConnection.client);
} finally {
	await scenarioConnection.client.close();
}

const discoveryMetrics = summarize(discoveryLatencies);
const toolCallMetrics = summarize(toolCallLatencies);
const thresholds = {
	coldStartMs: config.maxColdStartMs,
	discoveryP95Ms: config.maxDiscoveryP95Ms,
	toolCallP95Ms: config.maxToolCallP95Ms,
};
const withinThresholds = discoveryLatencies[0] <= thresholds.coldStartMs &&
	discoveryMetrics.p95 <= thresholds.discoveryP95Ms &&
	toolCallMetrics.p95 <= thresholds.toolCallP95Ms;

const report = {
	protocolVersion: MODERN_PROTOCOL_VERSION,
	target: new URL(config.url).origin,
	samples: config.iterations,
	coldStartDiscoveryMs: round(discoveryLatencies[0]),
	discoveryMs: discoveryMetrics,
	toolCallMs: toolCallMetrics,
	scenarios: {
		[ModelContextStatus.Known]: knownContext.status,
		[ModelContextStatus.UnknownReasoning]: unknownContext.status,
		[ModelContextStatus.Unavailable]: unavailableContext.status,
		concurrentIsolation,
	},
	thresholds,
	withinThresholds,
};

console.log(JSON.stringify(report, null, 2));
if (!withinThresholds) {
	Deno.exitCode = 1;
}

async function verifyHealth(): Promise<void> {
	const healthUrl = new URL(config.url);
	healthUrl.pathname = "/healthz";
	healthUrl.search = "";
	healthUrl.hash = "";
	const response = await fetch(healthUrl);
	if (!response.ok) {
		throw new Error(`Health check failed with HTTP ${response.status}.`);
	}
}

async function verifyModernProtocolFailures(): Promise<void> {
	const mismatch = await sendModernProbe(
		MODERN_PROTOCOL_VERSION,
		"tools/call",
		createModernListRequest(MODERN_PROTOCOL_VERSION),
	);
	if (mismatch.status !== 400 || ProtocolErrorResponseSchema.parse(await mismatch.json()).error.code !== -32020) {
		throw new Error("Modern routing-header mismatch did not return -32020.");
	}

	const unsupportedVersion = "2099-01-01";
	const unsupported = await sendModernProbe(
		unsupportedVersion,
		"tools/list",
		createModernListRequest(unsupportedVersion),
	);
	if (
		unsupported.status !== 400 || ProtocolErrorResponseSchema.parse(await unsupported.json()).error.code !== -32022
	) {
		throw new Error("Unsupported modern protocol version did not return -32022.");
	}
}

function sendModernProbe(
	protocolVersion: string,
	method: string,
	body: ReturnType<typeof createModernListRequest>,
): Promise<Response> {
	const headers = new Headers({
		accept: "application/json",
		"content-type": "application/json",
		"mcp-method": method,
		"mcp-protocol-version": protocolVersion,
	});
	if (config.authToken !== undefined) {
		headers.set("authorization", `Bearer ${config.authToken}`);
	}
	return fetch(config.url, {
		method: "POST",
		headers,
		body: JSON.stringify(body),
	});
}

function createModernListRequest(protocolVersion: string) {
	return {
		jsonrpc: "2.0",
		id: "smoke-protocol-probe",
		method: "tools/list",
		params: {
			_meta: {
				"io.modelcontextprotocol/protocolVersion": protocolVersion,
				"io.modelcontextprotocol/clientInfo": {
					name: "ai-disclosure-hosted-smoke",
					version: "0.1.0",
				},
				"io.modelcontextprotocol/clientCapabilities": {},
			},
		},
	};
}

async function connectModernClient(): Promise<ConnectedClient> {
	const client = new Client({
		name: "ai-disclosure-hosted-smoke",
		version: "0.1.0",
	}, {
		versionNegotiation: { mode: { pin: MODERN_PROTOCOL_VERSION } },
	});
	const headers = new Headers();
	if (config.authToken !== undefined) {
		headers.set("authorization", `Bearer ${config.authToken}`);
	}
	const transport = new StreamableHTTPClientTransport(new URL(config.url), {
		requestInit: { headers },
		fetch: statelessFetch,
	});
	const startedAt = performance.now();
	await client.connect(transport);
	return { client, discoveryLatencyMs: performance.now() - startedAt };
}

async function statelessFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
	const response = await fetch(input, init);
	if (response.headers.has("mcp-session-id")) {
		throw new Error("Stateless hosted endpoint returned MCP-Session-Id.");
	}
	return response;
}

async function callTool(client: Client, metadata?: CodexTurnMetadata): Promise<ModelContext> {
	const response = await client.callTool({
		name: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
		arguments: {},
		_meta: metadata === undefined ? {} : { [CODEX_TURN_METADATA_KEY]: metadata },
	});
	const context = ModelContextSchema.safeParse(response.structuredContent);
	if (!context.success) {
		throw new Error("Hosted MCP tool returned an invalid model-context result.");
	}
	return context.data;
}

async function verifyConcurrentIsolation(client: Client): Promise<boolean> {
	const expectedModels = Array.from(
		{ length: config.concurrency },
		(_unused, index) => `concurrent-smoke-model-${index}`,
	);
	const contexts = await Promise.all(expectedModels.map((model) =>
		callTool(client, {
			model,
			reasoning_effort: "low",
		})
	));
	return contexts.every((context, index) => context.model === expectedModels[index]);
}

function summarize(samples: number[]): { p50: number; p95: number; max: number } {
	const sortedSamples = [...samples].sort((left, right) => left - right);
	return {
		p50: round(percentile(sortedSamples, 50)),
		p95: round(percentile(sortedSamples, 95)),
		max: round(sortedSamples.at(-1) ?? 0),
	};
}

function percentile(sortedSamples: number[], percentileValue: number): number {
	const index = Math.max(0, Math.ceil((percentileValue / 100) * sortedSamples.length) - 1);
	return sortedSamples[index];
}

function round(value: number): number {
	return Math.round(value * 1_000) / 1_000;
}
