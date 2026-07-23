import { assertArrayIncludes, assertEquals, assertStringIncludes, assertThrows } from "@std/assert";
import { z } from "zod";
import type { ModelContext } from "../model_context/model_context.ts";
import { buildCodexSmokeArgs, extractCodexSmokeResults, rewriteCodexSmokeRequest } from "./_codex.ts";

const TURN_METADATA_KEY = "x-codex-turn-metadata";
const RewrittenRequestSchema = z.object({
	params: z.object({
		_meta: z.object({
			progressToken: z.string().optional(),
			[TURN_METADATA_KEY]: z.object({
				model: z.string().optional(),
			}).optional(),
		}),
	}),
});

Deno.test("Codex smoke request rewriting produces unknown context without retaining unrelated turn metadata", () => {
	const request = createToolCallRequest();
	const rewritten = RewrittenRequestSchema.parse(rewriteCodexSmokeRequest(request, "unknown"));
	const meta = rewritten.params._meta;

	assertEquals(meta[TURN_METADATA_KEY], { model: "gpt-5.6-sol" });
	assertEquals(request.params._meta[TURN_METADATA_KEY].reasoning_effort, "high");
});

Deno.test("Codex smoke request rewriting removes turn metadata for unavailable context", () => {
	const rewritten = RewrittenRequestSchema.parse(rewriteCodexSmokeRequest(createToolCallRequest(), "unavailable"));
	const meta = rewritten.params._meta;

	assertEquals(TURN_METADATA_KEY in meta, false);
	assertEquals(meta.progressToken, "keep-protocol-metadata");
});

Deno.test("Codex smoke request rewriting leaves known and non-tool requests unchanged", () => {
	const toolCall = createToolCallRequest();
	const initialize = { jsonrpc: "2.0", id: 1, method: "initialize", params: {} };

	assertEquals(rewriteCodexSmokeRequest(toolCall, "known"), toolCall);
	assertEquals(rewriteCodexSmokeRequest(initialize, "unknown"), initialize);
});

Deno.test("Codex smoke request rewriting sanitizes batch calls with malformed metadata", () => {
	const malformedMetadataCall = {
		...createToolCallRequest(),
		params: {
			name: "get_coding_agent_model_context",
			arguments: {},
			_meta: "not-an-object",
		},
	};
	const rewritten = z.array(RewrittenRequestSchema).parse(rewriteCodexSmokeRequest(
		[createToolCallRequest(), malformedMetadataCall],
		"unknown",
	));
	const knownParams = rewritten[0].params;
	const malformedParams = rewritten[1].params;

	assertEquals(knownParams._meta[TURN_METADATA_KEY], {
		model: "gpt-5.6-sol",
	});
	assertEquals(malformedParams._meta, { [TURN_METADATA_KEY]: {} });
});

Deno.test("Codex smoke result extraction returns one normalized context per isolated server", () => {
	const output = [
		createCodexToolEvent("hosted_known", {
			status: "known",
			model: "gpt-5.6-sol",
			reasoningLevel: "high",
			source: "request:x-codex-turn-metadata",
		}),
		createCodexToolEvent("hosted_unknown", {
			status: "unknown",
			model: "gpt-5.6-sol",
			reasoningLevel: null,
			source: "request:x-codex-turn-metadata",
			reason: "Reasoning effort was not provided.",
		}),
		createCodexToolEvent("hosted_unavailable", {
			status: "unavailable",
			model: null,
			reasoningLevel: null,
			source: "request:x-codex-turn-metadata",
			reason: "Codex turn metadata did not include a model.",
		}),
	].map((event) => JSON.stringify(event)).join("\n");

	assertEquals(extractCodexSmokeResults(output), {
		hosted_known: {
			status: "known",
			model: "gpt-5.6-sol",
			reasoningLevel: "high",
			source: "request:x-codex-turn-metadata",
		},
		hosted_unknown: {
			status: "unknown",
			model: "gpt-5.6-sol",
			reasoningLevel: null,
			source: "request:x-codex-turn-metadata",
			reason: "Reasoning effort was not provided.",
		},
		hosted_unavailable: {
			status: "unavailable",
			model: null,
			reasoningLevel: null,
			source: "request:x-codex-turn-metadata",
			reason: "Codex turn metadata did not include a model.",
		},
	});
});

Deno.test("Codex smoke result extraction rejects incomplete client runs", () => {
	const output = JSON.stringify(createCodexToolEvent("hosted_known", {
		status: "known",
		model: "gpt-5.6-sol",
		reasoningLevel: "high",
		source: "request:x-codex-turn-metadata",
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
		createCodexToolEvent("hosted_known", {
			status: "known",
			model: "gpt-5.6-sol",
			reasoningLevel: "high",
			source: "request:x-codex-turn-metadata",
		}),
		createCodexToolEvent("hosted_unknown", {
			status: "unknown",
			model: "gpt-5.6-sol",
			reasoningLevel: null,
			source: "request:x-codex-turn-metadata",
		}),
		createCodexToolEvent("hosted_unavailable", {
			status: "unavailable",
			model: null,
			reasoningLevel: null,
			source: "none",
		}),
	].map((event) => typeof event === "string" ? event : JSON.stringify(event)).join("\n");

	assertEquals(Object.keys(extractCodexSmokeResults(output)), [
		"hosted_known",
		"hosted_unknown",
		"hosted_unavailable",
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
			name: "get_coding_agent_model_context",
			arguments: {},
			_meta: {
				progressToken: "keep-protocol-metadata",
				[TURN_METADATA_KEY]: {
					model: "gpt-5.6-sol",
					reasoning_effort: "high",
					session_id: "discard-session",
					workspace: "/private/workspace",
				},
			},
		},
	};
}

function createCodexToolEvent(server: string, structuredContent: ModelContext) {
	return {
		type: "item.completed",
		item: {
			type: "mcp_tool_call",
			server,
			tool: "get_coding_agent_model_context",
			status: "completed",
			result: { structured_content: structuredContent },
			error: null,
		},
	};
}
