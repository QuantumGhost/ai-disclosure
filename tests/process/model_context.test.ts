import { assertEquals } from "@std/assert";

import { ModelContextStatus } from "../../src/model_context/model_context.ts";
import { getCodingAgentModelContext } from "../../src/process/_model_context.ts";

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
			status: ModelContextStatus.Known,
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
			status: ModelContextStatus.Known,
			model: "gpt-5-codex-from-env-file",
			reasoningLevel: "high",
			source: `json-file:${contextFile}`,
		});
	} finally {
		await Deno.remove(contextDir, { recursive: true });
	}
});

Deno.test("getCodingAgentModelContext preserves unknown reasoning for file context", async () => {
	await Deno.mkdir("./tmp", { recursive: true });
	const contextDir = await Deno.makeTempDir({
		dir: "./tmp",
		prefix: "context-test-",
	});
	try {
		const contextFile = await Deno.makeTempFile({ dir: contextDir, suffix: ".json" });
		await Deno.writeTextFile(contextFile, JSON.stringify({ model: "file-model-without-reasoning" }));

		assertEquals(await getCodingAgentModelContext({ contextFile, env: {} }), {
			status: ModelContextStatus.UnknownReasoning,
			model: "file-model-without-reasoning",
			reasoningLevel: null,
			source: `json-file:${contextFile}`,
			reason: "Codex context did not include a reasoning level.",
		});
	} finally {
		await Deno.remove(contextDir, { recursive: true });
	}
});

Deno.test("getCodingAgentModelContext sanitizes malformed JSON file context", async () => {
	await Deno.mkdir("./tmp", { recursive: true });
	const contextDir = await Deno.makeTempDir({
		dir: "./tmp",
		prefix: "context-test-",
	});
	try {
		const contextFile = await Deno.makeTempFile({ dir: contextDir, suffix: ".json" });
		await Deno.writeTextFile(contextFile, "{malformed-json");

		assertEquals(await getCodingAgentModelContext({ contextFile, env: {} }), {
			status: ModelContextStatus.Unavailable,
			model: null,
			reasoningLevel: null,
			source: `json-file:${contextFile}`,
			reason: "Codex context JSON could not be parsed.",
		});
	} finally {
		await Deno.remove(contextDir, { recursive: true });
	}
});
