import { assertEquals, assertThrows } from "@std/assert";

import {
	createHostedModelContextResolver,
	ModelContextSchema,
	ModelContextStatus,
	NO_MODEL_CONTEXT_SOURCE,
	parseCodexContext,
} from "./model_context.ts";

Deno.test("ModelContextSchema accepts every valid model-context state", () => {
	for (
		const context of [
			{
				status: ModelContextStatus.Known,
				model: "gpt-5-codex",
				reasoningLevel: "high",
				source: "test-source",
			},
			{
				status: ModelContextStatus.UnknownReasoning,
				model: "gpt-5-codex",
				reasoningLevel: null,
				source: "env:CODEX_MODEL",
				reason: "Codex context did not include a reasoning level.",
			},
			{
				status: ModelContextStatus.Unavailable,
				model: null,
				reasoningLevel: null,
				source: NO_MODEL_CONTEXT_SOURCE,
				reason: "No supported Codex model context source was available.",
			},
		] as const
	) {
		assertEquals(ModelContextSchema.parse(context), context);
	}
});

Deno.test("ModelContextSchema rejects invalid state-dependent field combinations", () => {
	for (
		const context of [
			{
				status: "invalid",
				model: "gpt-5-codex",
				reasoningLevel: "high",
				source: "test",
			},
			{
				status: ModelContextStatus.Known,
				model: null,
				reasoningLevel: "high",
				source: "test",
			},
			{
				status: ModelContextStatus.Known,
				model: "gpt-5-codex",
				reasoningLevel: null,
				source: "test",
			},
			{
				status: ModelContextStatus.Known,
				model: "gpt-5-codex",
				reasoningLevel: "high",
				source: "test",
				reason: "Known context cannot include a failure reason.",
			},
			{
				status: ModelContextStatus.UnknownReasoning,
				model: null,
				reasoningLevel: null,
				source: "test",
				reason: "Codex context did not include a reasoning level.",
			},
			{
				status: ModelContextStatus.UnknownReasoning,
				model: "gpt-5-codex",
				reasoningLevel: "high",
				source: "test",
				reason: "Codex context did not include a reasoning level.",
			},
			{
				status: ModelContextStatus.UnknownReasoning,
				model: "gpt-5-codex",
				reasoningLevel: null,
				source: "test",
			},
			{
				status: ModelContextStatus.Unavailable,
				model: "gpt-5-codex",
				reasoningLevel: null,
				source: "test",
				reason: "No model was available.",
			},
			{
				status: ModelContextStatus.Unavailable,
				model: null,
				reasoningLevel: "high",
				source: "test",
				reason: "No model was available.",
			},
			{
				status: ModelContextStatus.Unavailable,
				model: null,
				reasoningLevel: null,
				source: "test",
			},
		]
	) {
		assertThrows(() => ModelContextSchema.parse(context));
	}
});

Deno.test("parseCodexContext returns known model context when model and reasoning level are present", () => {
	const context = parseCodexContext({
		model: "gpt-5-codex",
		reasoning_level: "high",
	}, "json-file:/tmp/codex-context.json");

	assertEquals(context, {
		status: ModelContextStatus.Known,
		model: "gpt-5-codex",
		reasoningLevel: "high",
		source: "json-file:/tmp/codex-context.json",
	});
});

Deno.test("parseCodexContext returns unknown reasoning level without guessing", () => {
	const context = parseCodexContext({
		model: "gpt-5-codex",
	}, "env:CODEX_MODEL_CONTEXT");

	assertEquals(context, {
		status: ModelContextStatus.UnknownReasoning,
		model: "gpt-5-codex",
		reasoningLevel: null,
		source: "env:CODEX_MODEL_CONTEXT",
		reason: "Codex context did not include a reasoning level.",
	});
});

Deno.test("parseCodexContext returns unavailable for unrecognized fields", () => {
	const context = parseCodexContext({
		engine: "gpt-5-codex",
		effort: "high",
	}, "json-file:/tmp/codex-context.json");

	assertEquals(context, {
		status: ModelContextStatus.Unavailable,
		model: null,
		reasoningLevel: null,
		source: "json-file:/tmp/codex-context.json",
		reason: "Codex context did not include a recognized model field.",
	});
});

Deno.test("hosted resolver never reads process-style fallback values", async () => {
	const resolver = createHostedModelContextResolver();

	assertEquals(await resolver.resolve(undefined), {
		status: ModelContextStatus.Unavailable,
		model: null,
		reasoningLevel: null,
		source: NO_MODEL_CONTEXT_SOURCE,
		reason: "No supported Codex request metadata was available.",
	});
});
