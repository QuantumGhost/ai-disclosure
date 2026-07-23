import { assertEquals, assertObjectMatch } from "@std/assert";

import {
	CODEX_TURN_METADATA_SOURCE,
	createHostedModelContextResolver,
	createLocalModelContextResolver,
	getCodingAgentModelContext,
	parseCodexContext,
	parseCodexTurnMetadata,
} from "./context.ts";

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

Deno.test("getCodingAgentModelContext reads Codex environment variables", async () => {
	const context = await getCodingAgentModelContext({
		env: {
			CODEX_MODEL: "gpt-5-codex",
			CODEX_REASONING_LEVEL: "high",
		},
	});

	assertEquals(context, {
		status: "known",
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
		status: "known",
		model: "gpt-5-codex",
		reasoningLevel: "minimal",
		source: "env:CODEX_MODEL_CONTEXT",
	});
});

Deno.test("getCodingAgentModelContext returns unavailable without context", async () => {
	const context = await getCodingAgentModelContext({
		env: {},
	});

	assertEquals(context, {
		status: "unavailable",
		model: null,
		reasoningLevel: null,
		source: "none",
		reason: "No supported Codex model context source was available.",
	});
});

Deno.test("parseCodexTurnMetadata returns request-scoped known context", () => {
	const context = parseCodexTurnMetadata({
		"x-codex-turn-metadata": {
			model: "gpt-5.6-sol",
			reasoning_effort: "high",
		},
	});

	assertEquals(context, {
		status: "known",
		model: "gpt-5.6-sol",
		reasoningLevel: "high",
		source: CODEX_TURN_METADATA_SOURCE,
	});
});

Deno.test("parseCodexTurnMetadata returns unknown reasoning without guessing", () => {
	const context = parseCodexTurnMetadata({
		"x-codex-turn-metadata": {
			model: "gpt-5.6-sol",
		},
	});

	assertEquals(context, {
		status: "unknown",
		model: "gpt-5.6-sol",
		reasoningLevel: null,
		source: CODEX_TURN_METADATA_SOURCE,
		reason: "Codex context did not include a reasoning level.",
	});
});

Deno.test("parseCodexTurnMetadata distinguishes missing and malformed metadata", () => {
	assertEquals(parseCodexTurnMetadata({}), null);
	assertEquals(
		parseCodexTurnMetadata({
			"x-codex-turn-metadata": "invalid",
		}),
		{
			status: "unavailable",
			model: null,
			reasoningLevel: null,
			source: CODEX_TURN_METADATA_SOURCE,
			reason: "Codex context was not a recognized JSON object.",
		},
	);
});

Deno.test("parseCodexTurnMetadata discards unrelated sensitive fields", () => {
	const context = parseCodexTurnMetadata({
		"x-codex-turn-metadata": {
			model: "client-supplied-model",
			reasoning_effort: "medium",
			session_id: "session-secret",
			thread_id: "thread-secret",
			workspace: "/private/workspace",
			git_remote: "ssh://private/repository",
		},
	});

	assertEquals(context, {
		status: "known",
		model: "client-supplied-model",
		reasoningLevel: "medium",
		source: CODEX_TURN_METADATA_SOURCE,
	});
	assertEquals(JSON.stringify(context).includes("secret"), false);
	assertEquals(JSON.stringify(context).includes("workspace"), false);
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

Deno.test("local resolver prefers request metadata before environment fallback", async () => {
	const resolver = createLocalModelContextResolver({
		env: {
			CODEX_MODEL: "fallback-model",
			CODEX_REASONING_LEVEL: "low",
		},
	});

	assertEquals(
		await resolver.resolve(
			parseCodexTurnMetadata({
				"x-codex-turn-metadata": {
					model: "request-model",
					reasoning_effort: "high",
				},
			}) ?? undefined,
		),
		{
			status: "known",
			model: "request-model",
			reasoningLevel: "high",
			source: CODEX_TURN_METADATA_SOURCE,
		},
	);
	assertEquals(await resolver.resolve(undefined), {
		status: "known",
		model: "fallback-model",
		reasoningLevel: "low",
		source: "env:CODEX_MODEL",
	});
});
