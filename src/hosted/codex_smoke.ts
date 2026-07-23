import { z } from "zod";
import type { ModelContext } from "../context.ts";

const TURN_METADATA_KEY = "x-codex-turn-metadata";
const JsonObjectSchema = z.record(z.unknown());
const JsonRpcRequestSchema = z.object({
	method: z.string(),
	params: JsonObjectSchema,
}).passthrough();
const CodexTurnMetadataSchema = z.object({
	model: z.string().trim().min(1),
}).passthrough();
const ModelContextSchema = z.object({
	status: z.enum(["known", "unknown", "unavailable"]),
	model: z.string().nullable(),
	reasoningLevel: z.string().nullable(),
	source: z.string(),
	reason: z.string().optional(),
});
const CompletedCodexToolEventSchema = z.object({
	type: z.literal("item.completed"),
	item: z.object({
		type: z.literal("mcp_tool_call"),
		server: z.string(),
		tool: z.literal("get_coding_agent_model_context"),
		status: z.literal("completed"),
		result: z.object({
			structured_content: ModelContextSchema,
		}),
	}),
});

export const CODEX_SMOKE_SERVERS = [
	"hosted_known",
	"hosted_unknown",
	"hosted_unavailable",
] as const;

export type CodexSmokeScenario = "known" | "unknown" | "unavailable";

export type CodexSmokeArgsOptions = {
	cwd: string;
	model: string;
	reasoningEffort: string;
	proxyBaseUrl: string;
};

export function rewriteCodexSmokeRequest(payload: unknown, scenario: CodexSmokeScenario): unknown {
	if (scenario === "known") {
		return payload;
	}
	if (Array.isArray(payload)) {
		return payload.map((item) => rewriteCodexSmokeRequest(item, scenario));
	}

	const request = JsonRpcRequestSchema.safeParse(payload);
	if (!request.success || request.data.method !== "tools/call") {
		return payload;
	}

	const meta = JsonObjectSchema.safeParse(request.data.params._meta);
	const rewrittenMeta = meta.success ? { ...meta.data } : {};
	if (scenario === "unavailable") {
		delete rewrittenMeta[TURN_METADATA_KEY];
	} else {
		const turnMetadata = CodexTurnMetadataSchema.safeParse(rewrittenMeta[TURN_METADATA_KEY]);
		rewrittenMeta[TURN_METADATA_KEY] = turnMetadata.success ? { model: turnMetadata.data.model } : {};
	}

	return {
		...request.data,
		params: {
			...request.data.params,
			_meta: rewrittenMeta,
		},
	};
}

export function extractCodexSmokeResults(output: string): Record<string, ModelContext> {
	const results: Record<string, ModelContext> = {};
	for (const line of output.split("\n")) {
		if (line.trim() === "") {
			continue;
		}

		let value: unknown;
		try {
			value = JSON.parse(line);
		} catch {
			continue;
		}
		const event = CompletedCodexToolEventSchema.safeParse(value);
		if (
			event.success && CODEX_SMOKE_SERVERS.includes(event.data.item.server as typeof CODEX_SMOKE_SERVERS[number])
		) {
			results[event.data.item.server] = event.data.item.result.structured_content;
		}
	}

	for (const server of CODEX_SMOKE_SERVERS) {
		if (results[server] === undefined) {
			throw new Error(`Missing completed Codex MCP tool result for ${server}.`);
		}
	}
	return results;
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
			"-c",
			`mcp_servers.${server}.bearer_token_env_var="MCP_AUTH_TOKEN"`,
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
