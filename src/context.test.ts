import { assertEquals, assertObjectMatch } from "@std/assert";

import { getCodingAgentModelContext, parseCodexContext } from "./context.ts";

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

Deno.test("getCodingAgentModelContext prefers JSON file context over environment context", async () => {
	await Deno.mkdir("./tmp", { recursive: true });
	const contextDir = await Deno.makeTempDir({
		dir: "./tmp",
		prefix: "context-test-",
	});
	try {
		const contextFile = await Deno.makeTempFile({
			dir: contextDir,
			prefix: "codex-context-",
			suffix: ".json",
		});
		await Deno.writeTextFile(
			contextFile,
			JSON.stringify({
				model: "gpt-5-codex-from-file",
				reasoningLevel: "medium",
			}),
		);

		const context = await getCodingAgentModelContext({
			contextFile,
			env: {
				CODEX_MODEL: "gpt-5-codex-from-env",
				CODEX_REASONING_LEVEL: "low",
			},
		});

		assertEquals(context, {
			status: "known",
			model: "gpt-5-codex-from-file",
			reasoningLevel: "medium",
			source: `json-file:${contextFile}`,
		});
	} finally {
		await Deno.remove(contextDir, { recursive: true });
	}
});

Deno.test("getCodingAgentModelContext reads configured JSON file path from environment", async () => {
	await Deno.mkdir("./tmp", { recursive: true });
	const contextDir = await Deno.makeTempDir({
		dir: "./tmp",
		prefix: "context-test-",
	});
	try {
		const contextFile = await Deno.makeTempFile({
			dir: contextDir,
			prefix: "codex-context-",
			suffix: ".json",
		});
		await Deno.writeTextFile(
			contextFile,
			JSON.stringify({
				model_name: "gpt-5-codex-from-env-file",
				reasoning_effort: "high",
			}),
		);

		const context = await getCodingAgentModelContext({
			env: {
				CODEX_MODEL_CONTEXT_FILE: contextFile,
				CODEX_MODEL_CONTEXT: JSON.stringify({
					model: "gpt-5-codex-from-json-env",
					reasoningLevel: "low",
				}),
			},
		});

		assertEquals(context, {
			status: "known",
			model: "gpt-5-codex-from-env-file",
			reasoningLevel: "high",
			source: `json-file:${contextFile}`,
		});
	} finally {
		await Deno.remove(contextDir, { recursive: true });
	}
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
