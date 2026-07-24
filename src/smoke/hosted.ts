import { z } from "zod";
import { CODEX_TURN_METADATA_KEY, CURRENT_CODING_AGENT_MODEL_TOOL_NAME } from "../mcp/protocol.ts";
import { type ModelContext, ModelContextSchema, ModelContextStatus } from "../model_context/model_context.ts";

const PROTOCOL_VERSION = "2025-06-18";

const SmokeConfigSchema = z.object({
	url: z.string().url().refine((value) => {
		const protocol = new URL(value).protocol;
		return protocol === "http:" || protocol === "https:";
	}, "MCP_SMOKE_URL must use http or https."),
	authToken: z.string().min(1).optional(),
	iterations: z.coerce.number().int().min(1).max(20).default(20),
	concurrency: z.coerce.number().int().min(2).max(16).default(8),
	maxColdStartMs: z.coerce.number().positive().default(5_000),
	maxInitializeP95Ms: z.coerce.number().positive().default(2_000),
	maxToolCallP95Ms: z.coerce.number().positive().default(2_000),
});

const ToolResponseSchema = z.object({
	result: z.object({
		structuredContent: ModelContextSchema,
	}),
});

const InitializeResponseSchema = z.object({
	result: z.object({
		protocolVersion: z.string(),
	}),
});

type CodexTurnMetadata = {
	model: string;
	reasoning_effort?: string;
};

type InitializeRequest = {
	jsonrpc: "2.0";
	id: number;
	method: "initialize";
	params: {
		protocolVersion: string;
		capabilities: Record<string, never>;
		clientInfo: {
			name: string;
			version: string;
		};
	};
};

type ToolCallRequest = {
	jsonrpc: "2.0";
	id: number;
	method: "tools/call";
	params: {
		name: string;
		arguments: Record<string, never>;
		_meta: Record<string, CodexTurnMetadata>;
	};
};

type McpRequest = InitializeRequest | ToolCallRequest;

const config = SmokeConfigSchema.parse({
	url: Deno.env.get("MCP_SMOKE_URL"),
	authToken: Deno.env.get("MCP_AUTH_TOKEN"),
	iterations: Deno.env.get("MCP_SMOKE_ITERATIONS"),
	concurrency: Deno.env.get("MCP_SMOKE_CONCURRENCY"),
	maxColdStartMs: Deno.env.get("MCP_SMOKE_MAX_COLD_START_MS"),
	maxInitializeP95Ms: Deno.env.get("MCP_SMOKE_MAX_INITIALIZE_P95_MS"),
	maxToolCallP95Ms: Deno.env.get("MCP_SMOKE_MAX_TOOL_CALL_P95_MS"),
});

const initializeLatencies: number[] = [];
const toolCallLatencies: number[] = [];
let nextRequestId = 1;

await verifyHealth();

for (let index = 0; index < config.iterations; index += 1) {
	const initializeMeasurement = await measureRequest(
		createInitializeRequest(nextRequestId++),
		InitializeResponseSchema,
	);
	initializeLatencies.push(initializeMeasurement.latencyMs);

	const toolMeasurement = await measureRequest(
		createToolCall(nextRequestId++, {
			model: `smoke-model-${index}`,
			reasoning_effort: "high",
		}),
		ToolResponseSchema,
	);
	const toolContext = toolMeasurement.body.result.structuredContent;
	if (toolContext.status !== ModelContextStatus.Known) {
		throw new Error(`Expected known context during latency sampling, received ${toolContext.status}.`);
	}
	toolCallLatencies.push(toolMeasurement.latencyMs);
}

const knownContext = await callTool({
	model: "known-smoke-model",
	reasoning_effort: "medium",
});
const unknownContext = await callTool({ model: "unknown-smoke-model" });
const unavailableContext = await callTool(undefined);
const concurrentIsolation = await verifyConcurrentIsolation();

const initializeMetrics = summarize(initializeLatencies);
const toolCallMetrics = summarize(toolCallLatencies);
const thresholds = {
	coldStartMs: config.maxColdStartMs,
	initializeP95Ms: config.maxInitializeP95Ms,
	toolCallP95Ms: config.maxToolCallP95Ms,
};
const withinThresholds = initializeLatencies[0] <= thresholds.coldStartMs &&
	initializeMetrics.p95 <= thresholds.initializeP95Ms &&
	toolCallMetrics.p95 <= thresholds.toolCallP95Ms;

const report = {
	target: new URL(config.url).origin,
	samples: config.iterations,
	coldStartInitializeMs: round(initializeLatencies[0]),
	initializeMs: initializeMetrics,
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

async function callTool(metadata?: CodexTurnMetadata): Promise<ModelContext> {
	const response = await sendMcpRequest(createToolCall(nextRequestId++, metadata), ToolResponseSchema);
	return response.result.structuredContent;
}

async function verifyConcurrentIsolation(): Promise<boolean> {
	const expectedModels = Array.from(
		{ length: config.concurrency },
		(_unused, index) => `concurrent-smoke-model-${index}`,
	);
	const contexts = await Promise.all(expectedModels.map((model) =>
		callTool({
			model,
			reasoning_effort: "low",
		})
	));
	return contexts.every((context, index) => context.model === expectedModels[index]);
}

async function measureRequest<TSchema extends z.ZodTypeAny>(
	body: McpRequest,
	responseSchema: TSchema,
): Promise<{ body: z.output<TSchema>; latencyMs: number }> {
	const startedAt = performance.now();
	const responseBody = await sendMcpRequest(body, responseSchema);
	return {
		body: responseBody,
		latencyMs: performance.now() - startedAt,
	};
}

async function sendMcpRequest<TSchema extends z.ZodTypeAny>(
	body: McpRequest,
	responseSchema: TSchema,
): Promise<z.output<TSchema>> {
	const response = await fetch(config.url, {
		method: "POST",
		headers: createRequestHeaders(),
		body: JSON.stringify(body),
	});
	if (response.headers.has("mcp-session-id")) {
		throw new Error("Stateless hosted endpoint returned MCP-Session-Id.");
	}
	if (response.status !== 200) {
		throw new Error(`Hosted MCP request failed with HTTP ${response.status}.`);
	}
	return responseSchema.parse(await response.json());
}

function createRequestHeaders(): Headers {
	const headers = new Headers({
		accept: "application/json, text/event-stream",
		"content-type": "application/json",
		"mcp-protocol-version": PROTOCOL_VERSION,
	});
	if (config.authToken !== undefined) {
		headers.set("authorization", `Bearer ${config.authToken}`);
	}
	return headers;
}

function createInitializeRequest(id: number): InitializeRequest {
	return {
		jsonrpc: "2.0",
		id,
		method: "initialize",
		params: {
			protocolVersion: PROTOCOL_VERSION,
			capabilities: {},
			clientInfo: {
				name: "ai-disclosure-hosted-smoke",
				version: "0.1.0",
			},
		},
	};
}

function createToolCall(id: number, metadata?: CodexTurnMetadata): ToolCallRequest {
	return {
		jsonrpc: "2.0",
		id,
		method: "tools/call",
		params: {
			name: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
			arguments: {},
			_meta: metadata === undefined ? {} : { [CODEX_TURN_METADATA_KEY]: metadata },
		},
	};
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
