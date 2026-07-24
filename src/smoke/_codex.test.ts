import { assertArrayIncludes, assertEquals, assertStringIncludes, assertThrows } from "@std/assert";
import { z } from "zod";
import {
	CODEX_TURN_METADATA_KEY,
	CODEX_TURN_METADATA_SOURCE,
	CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
} from "../mcp/protocol.ts";
import { type ModelContext, ModelContextStatus, NO_MODEL_CONTEXT_SOURCE } from "../model_context/model_context.ts";
import {
	buildCodexSmokeArgs,
	CodexSmokeScenario,
	CodexSmokeServer,
	extractCodexSmokeResults,
	rewriteCodexSmokeRequest,
} from "./_codex.ts";

const RewrittenRequestSchema = z.object({
	params: z.object({
		_meta: z.object({
			progressToken: z.string().optional(),
			[CODEX_TURN_METADATA_KEY]: z.object({
				model: z.string().optional(),
			}).optional(),
		}),
	}),
});

Deno.test("Codex smoke request rewriting produces unknown context without retaining unrelated turn metadata", () => {
	const request = createToolCallRequest();
	const rewritten = RewrittenRequestSchema.parse(
		rewriteCodexSmokeRequest(request, CodexSmokeScenario.UnknownReasoning),
	);
	const meta = rewritten.params._meta;

	assertEquals(meta[CODEX_TURN_METADATA_KEY], { model: "gpt-5.6-sol" });
	assertEquals(request.params._meta[CODEX_TURN_METADATA_KEY].reasoning_effort, "high");
});

Deno.test("Codex smoke request rewriting removes turn metadata for unavailable context", () => {
	const rewritten = RewrittenRequestSchema.parse(
		rewriteCodexSmokeRequest(createToolCallRequest(), CodexSmokeScenario.Unavailable),
	);
	const meta = rewritten.params._meta;

	assertEquals(CODEX_TURN_METADATA_KEY in meta, false);
	assertEquals(meta.progressToken, "keep-protocol-metadata");
});

Deno.test("Codex smoke request rewriting leaves known and non-tool requests unchanged", () => {
	const toolCall = createToolCallRequest();
	const initialize = { jsonrpc: "2.0", id: 1, method: "initialize", params: {} };

	assertEquals(rewriteCodexSmokeRequest(toolCall, CodexSmokeScenario.Known), toolCall);
	assertEquals(rewriteCodexSmokeRequest(initialize, CodexSmokeScenario.UnknownReasoning), initialize);
});

Deno.test("Codex smoke request rewriting sanitizes batch calls with malformed metadata", () => {
	const malformedMetadataCall = {
		...createToolCallRequest(),
		params: {
			name: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
			arguments: {},
			_meta: "not-an-object",
		},
	};
	const rewritten = z.array(RewrittenRequestSchema).parse(rewriteCodexSmokeRequest(
		[createToolCallRequest(), malformedMetadataCall],
		CodexSmokeScenario.UnknownReasoning,
	));
	const knownParams = rewritten[0].params;
	const malformedParams = rewritten[1].params;

	assertEquals(knownParams._meta[CODEX_TURN_METADATA_KEY], {
		model: "gpt-5.6-sol",
	});
	assertEquals(malformedParams._meta, { [CODEX_TURN_METADATA_KEY]: {} });
});

Deno.test("Codex smoke result extraction returns one normalized context per isolated server", () => {
	const output = [
		createCodexToolEvent(CodexSmokeServer.HostedKnown, {
			status: ModelContextStatus.Known,
			model: "gpt-5.6-sol",
			reasoningLevel: "high",
			source: CODEX_TURN_METADATA_SOURCE,
		}),
		createCodexToolEvent(CodexSmokeServer.HostedUnknown, {
			status: ModelContextStatus.UnknownReasoning,
			model: "gpt-5.6-sol",
			reasoningLevel: null,
			source: CODEX_TURN_METADATA_SOURCE,
			reason: "Reasoning effort was not provided.",
		}),
		createCodexToolEvent(CodexSmokeServer.HostedUnavailable, {
			status: ModelContextStatus.Unavailable,
			model: null,
			reasoningLevel: null,
			source: CODEX_TURN_METADATA_SOURCE,
			reason: "Codex turn metadata did not include a model.",
		}),
	].map((event) => JSON.stringify(event)).join("\n");

	assertEquals(extractCodexSmokeResults(output), {
		[CodexSmokeServer.HostedKnown]: {
			status: ModelContextStatus.Known,
			model: "gpt-5.6-sol",
			reasoningLevel: "high",
			source: CODEX_TURN_METADATA_SOURCE,
		},
		[CodexSmokeServer.HostedUnknown]: {
			status: ModelContextStatus.UnknownReasoning,
			model: "gpt-5.6-sol",
			reasoningLevel: null,
			source: CODEX_TURN_METADATA_SOURCE,
			reason: "Reasoning effort was not provided.",
		},
		[CodexSmokeServer.HostedUnavailable]: {
			status: ModelContextStatus.Unavailable,
			model: null,
			reasoningLevel: null,
			source: CODEX_TURN_METADATA_SOURCE,
			reason: "Codex turn metadata did not include a model.",
		},
	});
});

Deno.test("Codex smoke result extraction rejects incomplete client runs", () => {
	const output = JSON.stringify(createCodexToolEvent(CodexSmokeServer.HostedKnown, {
		status: ModelContextStatus.Known,
		model: "gpt-5.6-sol",
		reasoningLevel: "high",
		source: CODEX_TURN_METADATA_SOURCE,
	}));

	assertThrows(
		() => extractCodexSmokeResults(output),
		Error,
		"Missing completed Codex MCP tool result for hosted_unknown.",
	);
});

Deno.test("Codex smoke result extraction ignores blank, malformed, and unrelated client events", () => {
	const output = [
		"",
		"not-json",
		JSON.stringify({ type: "item.completed", item: { type: "agent_message" } }),
		createCodexToolEvent(CodexSmokeServer.HostedKnown, {
			status: ModelContextStatus.Known,
			model: "gpt-5.6-sol",
			reasoningLevel: "high",
			source: CODEX_TURN_METADATA_SOURCE,
		}),
		createCodexToolEvent(CodexSmokeServer.HostedUnknown, {
			status: ModelContextStatus.UnknownReasoning,
			model: "gpt-5.6-sol",
			reasoningLevel: null,
			source: CODEX_TURN_METADATA_SOURCE,
			reason: "Reasoning effort was not provided.",
		}),
		createCodexToolEvent(CodexSmokeServer.HostedUnavailable, {
			status: ModelContextStatus.Unavailable,
			model: null,
			reasoningLevel: null,
			source: NO_MODEL_CONTEXT_SOURCE,
			reason: "Codex turn metadata did not include a model.",
		}),
	].map((event) => typeof event === "string" ? event : JSON.stringify(event)).join("\n");

	assertEquals(Object.keys(extractCodexSmokeResults(output)), [
		CodexSmokeServer.HostedKnown,
		CodexSmokeServer.HostedUnknown,
		CodexSmokeServer.HostedUnavailable,
	]);
});

Deno.test("Codex smoke arguments enforce isolated ephemeral configuration without plugin commands", () => {
	const args = buildCodexSmokeArgs({
		cwd: "/workspace/ai-disclosure",
		model: "gpt-5.6-sol",
		reasoningEffort: "high",
		proxyBaseUrl: "http://127.0.0.1:8123/",
		bearerTokenEnvironmentVariable: "MCP_AUTH_TOKEN",
	});

	assertArrayIncludes(args, [
		"--ask-for-approval",
		"never",
		"--sandbox",
		"read-only",
		"exec",
		"--ephemeral",
		"--ignore-user-config",
		"--ignore-rules",
	]);
	const serialized = args.join(" ");
	assertStringIncludes(serialized, 'mcp_servers.hosted_known.url="http://127.0.0.1:8123/known"');
	assertStringIncludes(serialized, 'bearer_token_env_var="MCP_AUTH_TOKEN"');
	assertStringIncludes(serialized, 'approval_mode="approve"');
	assertEquals(serialized.includes("plugin"), false);
});

Deno.test("Codex smoke arguments omit bearer configuration for credential-free servers", () => {
	const args = buildCodexSmokeArgs({
		cwd: "/workspace/ai-disclosure",
		model: "gpt-5.6-sol",
		reasoningEffort: "high",
		proxyBaseUrl: "http://127.0.0.1:8123",
	});

	assertEquals(args.join(" ").includes("bearer_token_env_var"), false);
});

function createToolCallRequest() {
	return {
		jsonrpc: "2.0",
		id: 2,
		method: "tools/call",
		params: {
			name: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
			arguments: {},
			_meta: {
				progressToken: "keep-protocol-metadata",
				[CODEX_TURN_METADATA_KEY]: {
					model: "gpt-5.6-sol",
					reasoning_effort: "high",
					session_id: "discard-session",
					workspace: "/private/workspace",
				},
			},
		},
	};
}

function createCodexToolEvent(server: CodexSmokeServer, structuredContent: ModelContext) {
	return {
		type: "item.completed",
		item: {
			type: "mcp_tool_call",
			server,
			tool: CURRENT_CODING_AGENT_MODEL_TOOL_NAME,
			status: "completed",
			result: { structured_content: structuredContent },
			error: null,
		},
	};
}
