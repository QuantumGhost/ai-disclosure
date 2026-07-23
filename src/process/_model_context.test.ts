import { assertEquals, assertObjectMatch } from "@std/assert";

import { CODEX_TURN_METADATA_SOURCE } from "../mcp/protocol.ts";
import { ModelContextStatus, NO_MODEL_CONTEXT_SOURCE } from "../model_context/model_context.ts";
import { createLocalModelContextResolver, getCodingAgentModelContext } from "./_model_context.ts";

Deno.test("getCodingAgentModelContext reads Codex environment variables", async () => {
	const context = await getCodingAgentModelContext({
		env: {
			CODEX_MODEL: "gpt-5-codex",
			CODEX_REASONING_LEVEL: "high",
		},
	});

	assertEquals(context, {
		status: ModelContextStatus.Known,
		model: "gpt-5-codex",
		reasoningLevel: "high",
		source: "env:CODEX_MODEL",
	});
});

Deno.test("getCodingAgentModelContext reads JSON environment context", async () => {
	const context = await getCodingAgentModelContext({
		env: {
			CODEX_MODEL_CONTEXT: JSON.stringify({
				model: "gpt-5-codex",
				reasoning_level: "minimal",
			}),
		},
	});

	assertObjectMatch(context, {
		status: ModelContextStatus.Known,
		model: "gpt-5-codex",
		reasoningLevel: "minimal",
		source: "env:CODEX_MODEL_CONTEXT",
	});
});

Deno.test("getCodingAgentModelContext returns unavailable without context", async () => {
	const context = await getCodingAgentModelContext({ env: {} });

	assertEquals(context, {
		status: ModelContextStatus.Unavailable,
		model: null,
		reasoningLevel: null,
		source: NO_MODEL_CONTEXT_SOURCE,
		reason: "No supported Codex model context source was available.",
	});
});

Deno.test("local resolver prefers request context before environment fallback", async () => {
	const resolver = createLocalModelContextResolver({
		env: {
			CODEX_MODEL: "fallback-model",
			CODEX_REASONING_LEVEL: "low",
		},
	});

	assertEquals(
		await resolver.resolve({
			status: ModelContextStatus.Known,
			model: "request-model",
			reasoningLevel: "high",
			source: CODEX_TURN_METADATA_SOURCE,
		}),
		{
			status: ModelContextStatus.Known,
			model: "request-model",
			reasoningLevel: "high",
			source: CODEX_TURN_METADATA_SOURCE,
		},
	);
	assertEquals(await resolver.resolve(undefined), {
		status: ModelContextStatus.Known,
		model: "fallback-model",
		reasoningLevel: "low",
		source: "env:CODEX_MODEL",
	});
});
