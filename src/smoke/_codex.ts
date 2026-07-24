import { z } from "zod";
import { CODEX_TURN_METADATA_KEY, CURRENT_CODING_AGENT_MODEL_TOOL_NAME } from "../mcp/protocol.ts";
import { type ModelContext, ModelContextSchema } from "../model_context/model_context.ts";
import { JsonObjectSchema, type JsonValue, JsonValueSchema } from "./_json.ts";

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

export enum CodexSmokeScenario {
	Known = "known",
	UnknownReasoning = "unknown",
	Unavailable = "unavailable",
}

export enum CodexSmokeServer {
	HostedKnown = "hosted_known",
	HostedUnknown = "hosted_unknown",
	HostedUnavailable = "hosted_unavailable",
}

export const CodexSmokeScenarioSchema = z.nativeEnum(CodexSmokeScenario);
const CodexSmokeServerSchema = z.nativeEnum(CodexSmokeServer);

export const CODEX_SMOKE_SERVERS = [
	CodexSmokeServer.HostedKnown,
	CodexSmokeServer.HostedUnknown,
	CodexSmokeServer.HostedUnavailable,
] as const;

const CODEX_SMOKE_SCENARIO_BY_SERVER = {
	[CodexSmokeServer.HostedKnown]: CodexSmokeScenario.Known,
	[CodexSmokeServer.HostedUnknown]: CodexSmokeScenario.UnknownReasoning,
	[CodexSmokeServer.HostedUnavailable]: CodexSmokeScenario.Unavailable,
} satisfies Record<CodexSmokeServer, CodexSmokeScenario>;

const CompletedCodexToolEventSchema = z.object({
	type: z.literal("item.completed"),
	item: z.object({
		type: z.literal("mcp_tool_call"),
		server: CodexSmokeServerSchema,
		tool: z.literal(CURRENT_CODING_AGENT_MODEL_TOOL_NAME),
		status: z.literal("completed"),
		result: z.object({
			structured_content: ModelContextSchema,
		}),
	}),
});

type CodexSmokeArgsOptions = {
	cwd: string;
	model: string;
	reasoningEffort: string;
	proxyBaseUrl: string;
	bearerTokenEnvironmentVariable?: string;
};

export function rewriteCodexSmokeRequest(payload: JsonValue, scenario: CodexSmokeScenario): JsonValue {
	if (scenario === CodexSmokeScenario.Known) {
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
	if (scenario === CodexSmokeScenario.Unavailable) {
		delete rewrittenMeta[CODEX_TURN_METADATA_KEY];
	} else {
		const turnMetadata = CodexTurnMetadataSchema.safeParse(rewrittenMeta[CODEX_TURN_METADATA_KEY]);
		rewrittenMeta[CODEX_TURN_METADATA_KEY] = turnMetadata.success ? { model: turnMetadata.data.model } : {};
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
		[CodexSmokeServer.HostedKnown]: requireCodexSmokeResult(results, CodexSmokeServer.HostedKnown),
		[CodexSmokeServer.HostedUnknown]: requireCodexSmokeResult(results, CodexSmokeServer.HostedUnknown),
		[CodexSmokeServer.HostedUnavailable]: requireCodexSmokeResult(results, CodexSmokeServer.HostedUnavailable),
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
		const scenario = CODEX_SMOKE_SCENARIO_BY_SERVER[server];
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
			`mcp_servers.${server}.tools.${CURRENT_CODING_AGENT_MODEL_TOOL_NAME}.approval_mode="approve"`,
		);
	}
	args.push(
		`Call ${CURRENT_CODING_AGENT_MODEL_TOOL_NAME} exactly once from each configured MCP server: ` +
			`${CODEX_SMOKE_SERVERS.join(", ")}. Do not call any other tool. ` +
			"After all three calls complete, return only a JSON object keyed by those server names.",
	);
	return args;
}
