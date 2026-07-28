import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import {
	StreamableHTTPClientTransport,
	StreamableHTTPError,
} from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { McpError } from "@modelcontextprotocol/sdk/types.js";
import { err, ok, ResultAsync as NeverthrowResultAsync } from "neverthrow";
import { z } from "zod";

import { CURRENT_CODING_AGENT_MODEL_TOOL_NAME } from "../mcp/protocol.ts";
import { createErrorContext, type Result, type ResultAsync } from "../result/result.ts";
import { type EvaluationAuthentication, EvaluationAuthenticationMode } from "./_config.ts";
import { type EvaluationFailure, EvaluationFailureReason } from "./_failure.ts";
import { JsonObjectSchema } from "./_json.ts";
import type { ToolMetadataSnapshot } from "./_report.ts";

const ToolAnnotationsSnapshotSchema = z.object({
	title: z.string().optional(),
	readOnlyHint: z.boolean().optional(),
	destructiveHint: z.boolean().optional(),
	idempotentHint: z.boolean().optional(),
	openWorldHint: z.boolean().optional(),
}).passthrough().transform((annotations) => ({
	title: annotations.title,
	readOnlyHint: annotations.readOnlyHint,
	destructiveHint: annotations.destructiveHint,
	idempotentHint: annotations.idempotentHint,
	openWorldHint: annotations.openWorldHint,
}));

const TargetToolMetadataSchema = z.object({
	name: z.literal(CURRENT_CODING_AGENT_MODEL_TOOL_NAME),
	title: z.string().optional(),
	description: z.string().optional(),
	inputSchema: JsonObjectSchema,
	annotations: ToolAnnotationsSnapshotSchema.optional(),
}).passthrough().transform((tool): ToolMetadataSnapshot => ({
	name: tool.name,
	title: tool.title,
	description: tool.description,
	inputSchema: tool.inputSchema,
	annotations: tool.annotations,
}));

const ToolListSchema = z.object({
	tools: z.array(JsonObjectSchema),
}).passthrough();

const ToolNameSchema = z.object({ name: z.string() }).passthrough();

type DiscoveryOptions = {
	targetUrl: URL;
	authentication: EvaluationAuthentication;
	timeoutMs: number;
};

class ExpectedDiscoveryError extends Error {}

export function discoverTargetTool(
	options: DiscoveryOptions,
): ResultAsync<ToolMetadataSnapshot, EvaluationFailure> {
	return NeverthrowResultAsync.fromSafePromise(runDiscovery(options)).andThen((result) => result);
}

async function runDiscovery(
	options: DiscoveryOptions,
): Promise<Result<ToolMetadataSnapshot, EvaluationFailure>> {
	const client = new Client({
		name: "ai-disclosure-model-context-evaluation",
		version: "0.1.0",
	});
	const headers = new Headers();
	if (options.authentication.mode === EvaluationAuthenticationMode.Bearer) {
		headers.set("authorization", `Bearer ${options.authentication.token}`);
	}
	const transport = new StreamableHTTPClientTransport(options.targetUrl, {
		requestInit: {
			headers,
			signal: AbortSignal.timeout(options.timeoutMs),
		},
		fetch: evaluationFetch,
	});

	try {
		await client.connect(transport);
		const toolList = await client.listTools();
		return parseTargetTool(toolList);
	} catch (error) {
		const expectedFailure = z.union([
			z.instanceof(ExpectedDiscoveryError),
			z.instanceof(McpError),
			z.instanceof(StreamableHTTPError),
		]).safeParse(error);
		if (expectedFailure.success) {
			return err(evaluationFailure(
				EvaluationFailureReason.DiscoveryFailed,
				"MCP discovery preflight failed.",
			));
		}
		throw error;
	} finally {
		await client.close();
	}
}

async function evaluationFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
	try {
		return await fetch(input, init);
	} catch (error) {
		const expectedFetchFailure = z.union([
			z.instanceof(TypeError),
			z.instanceof(DOMException).refine((failure) => failure.name === "AbortError"),
		]).safeParse(error);
		if (expectedFetchFailure.success) {
			throw new ExpectedDiscoveryError("Evaluation target request failed.");
		}
		throw error;
	}
}

function parseTargetTool(toolListInput: unknown): Result<ToolMetadataSnapshot, EvaluationFailure> {
	const toolList = ToolListSchema.safeParse(toolListInput);
	if (!toolList.success) {
		return err(evaluationFailure(
			EvaluationFailureReason.InvalidToolMetadata,
			"MCP discovery returned invalid tool metadata.",
		));
	}

	for (const tool of toolList.data.tools) {
		const toolName = ToolNameSchema.safeParse(tool);
		if (!toolName.success || toolName.data.name !== CURRENT_CODING_AGENT_MODEL_TOOL_NAME) {
			continue;
		}
		const targetTool = TargetToolMetadataSchema.safeParse(tool);
		return targetTool.success ? ok(targetTool.data) : err(evaluationFailure(
			EvaluationFailureReason.InvalidToolMetadata,
			"Target MCP tool metadata is invalid.",
		));
	}

	return err(evaluationFailure(
		EvaluationFailureReason.TargetToolMissing,
		"Target MCP tool is missing.",
	));
}

function evaluationFailure(
	evaluationFailure:
		| EvaluationFailureReason.DiscoveryFailed
		| EvaluationFailureReason.InvalidToolMetadata
		| EvaluationFailureReason.TargetToolMissing,
	message: string,
): EvaluationFailure {
	return {
		...createErrorContext(new Error(message)),
		evaluationFailure,
	};
}
