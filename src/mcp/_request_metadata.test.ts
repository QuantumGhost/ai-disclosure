import { assertEquals } from "@std/assert";

import { CODEX_TURN_METADATA_SOURCE, parseCodexTurnMetadata } from "./_request_metadata.ts";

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
