import { assertEquals } from "@std/assert";

import { createHostedModelContextResolver, parseCodexContext } from "./model_context.ts";

Deno.test("parseCodexContext returns known model context when model and reasoning level are present", () => {
	const context = parseCodexContext({
		model: "gpt-5-codex",
		reasoning_level: "high",
	}, "json-file:/tmp/codex-context.json");

	assertEquals(context, {
		status: "known",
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
		status: "unknown",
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
		status: "unavailable",
		model: null,
		reasoningLevel: null,
		source: "json-file:/tmp/codex-context.json",
		reason: "Codex context did not include a recognized model field.",
	});
});

Deno.test("hosted resolver never reads process-style fallback values", async () => {
	const resolver = createHostedModelContextResolver();

	assertEquals(await resolver.resolve(undefined), {
		status: "unavailable",
		model: null,
		reasoningLevel: null,
		source: "none",
		reason: "No supported Codex request metadata was available.",
	});
});
