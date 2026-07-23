import { z } from "zod";
import type { ModelContext } from "../model_context/model_context.ts";
import { JsonObjectSchema, type JsonValue, JsonValueSchema } from "./_json.ts";

const TURN_METADATA_KEY = "x-codex-turn-metadata";
const JsonRpcToolCallSchema = z.object({
	method: z.literal("tools/call"),
	params: z.object({
		_meta: JsonValueSchema.optional(),
	}).passthrough().transform(({ _meta }) => {
		const meta = JsonObjectSchema.safeParse(_meta);
		return { meta: meta.success ? meta.data : {} };
	}),
}).passthrough().transform(({ params }) => ({ meta: params.meta }));
const CodexTurnMetadataSchema = z.object({
	model: z.string().trim().min(1),
}).passthrough().transform(({ model }) => ({ model }));
const ModelContextSchema = z.object({
	status: z.enum(["known", "unknown", "unavailable"]),
	model: z.string().nullable(),
	reasoningLevel: z.string().nullable(),
	source: z.string(),
	reason: z.string().optional(),
});

export const CODEX_SMOKE_SERVERS = [
	"hosted_known",
	"hosted_unknown",
	"hosted_unavailable",
] as const;

export type CodexSmokeServer = typeof CODEX_SMOKE_SERVERS[number];

const CompletedCodexToolEventSchema = z.object({
	type: z.literal("item.completed"),
	item: z.object({
		type: z.literal("mcp_tool_call"),
		server: z.enum(CODEX_SMOKE_SERVERS),
		tool: z.literal("get_coding_agent_model_context"),
		status: z.literal("completed"),
		result: z.object({
			structured_content: ModelContextSchema,
		}),
	}),
});

export type CodexSmokeScenario = "known" | "unknown" | "unavailable";

export type CodexSmokeArgsOptions = {
	cwd: string;
	model: string;
	reasoningEffort: string;
	proxyBaseUrl: string;
	bearerTokenEnvironmentVariable?: string;
};

export function rewriteCodexSmokeRequest(payload: JsonValue, scenario: CodexSmokeScenario): JsonValue {
	if (scenario === "known") {
		return payload;
	}
	if (Array.isArray(payload)) {
		return payload.map((item) => rewriteCodexSmokeRequest(item, scenario));
	}

	const requestObject = JsonObjectSchema.safeParse(payload);
	const toolCall = JsonRpcToolCallSchema.safeParse(payload);
	if (!requestObject.success || !toolCall.success) {
		return payload;
	}

	const params = JsonObjectSchema.parse(requestObject.data.params);
	const rewrittenMeta = { ...toolCall.data.meta };
	if (scenario === "unavailable") {
		delete rewrittenMeta[TURN_METADATA_KEY];
	} else {
		const turnMetadata = CodexTurnMetadataSchema.safeParse(rewrittenMeta[TURN_METADATA_KEY]);
		rewrittenMeta[TURN_METADATA_KEY] = turnMetadata.success ? { model: turnMetadata.data.model } : {};
	}

	return {
		...requestObject.data,
		params: {
			...params,
			_meta: rewrittenMeta,
		},
	};
}

export function extractCodexSmokeResults(output: string): Record<CodexSmokeServer, ModelContext> {
	const results = new Map<CodexSmokeServer, ModelContext>();
	for (const line of output.split("\n")) {
		if (line.trim() === "") {
			continue;
		}

		let event: ReturnType<typeof CompletedCodexToolEventSchema.safeParse>;
		try {
			event = CompletedCodexToolEventSchema.safeParse(JSON.parse(line));
		} catch {
			continue;
		}
		if (event.success) {
			results.set(event.data.item.server, event.data.item.result.structured_content);
		}
	}

	return {
		hosted_known: requireCodexSmokeResult(results, "hosted_known"),
		hosted_unknown: requireCodexSmokeResult(results, "hosted_unknown"),
		hosted_unavailable: requireCodexSmokeResult(results, "hosted_unavailable"),
	};
}

function requireCodexSmokeResult(
	results: Map<CodexSmokeServer, ModelContext>,
	server: CodexSmokeServer,
): ModelContext {
	const result = results.get(server);
	if (result === undefined) {
		throw new Error(`Missing completed Codex MCP tool result for ${server}.`);
	}
	return result;
}

export function buildCodexSmokeArgs(options: CodexSmokeArgsOptions): string[] {
	const args = [
		"--ask-for-approval",
		"never",
		"--sandbox",
		"read-only",
		"exec",
		"--ephemeral",
		"--ignore-user-config",
		"--ignore-rules",
		"--skip-git-repo-check",
		"-C",
		options.cwd,
		"--json",
		"--model",
		options.model,
		"-c",
		`model_reasoning_effort=${JSON.stringify(options.reasoningEffort)}`,
	];
	const baseUrl = options.proxyBaseUrl.replace(/\/$/, "");
	for (const server of CODEX_SMOKE_SERVERS) {
		const scenario = server.replace("hosted_", "");
		args.push(
			"-c",
			`mcp_servers.${server}.url=${JSON.stringify(`${baseUrl}/${scenario}`)}`,
		);
		if (options.bearerTokenEnvironmentVariable !== undefined) {
			args.push(
				"-c",
				`mcp_servers.${server}.bearer_token_env_var=${JSON.stringify(options.bearerTokenEnvironmentVariable)}`,
			);
		}
		args.push(
			"-c",
			`mcp_servers.${server}.tools.get_coding_agent_model_context.approval_mode="approve"`,
		);
	}
	args.push(
		"Call get_coding_agent_model_context exactly once from each configured MCP server: " +
			"hosted_known, hosted_unknown, and hosted_unavailable. Do not call any other tool. " +
			"After all three calls complete, return only a JSON object keyed by those server names.",
	);
	return args;
}
