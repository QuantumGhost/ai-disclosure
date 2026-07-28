import { assert, assertEquals, assertInstanceOf } from "@std/assert";

import {
	DEFAULT_CODEX_BIN,
	DEFAULT_TIMEOUT_MS,
	DEFAULT_TRIAL_COUNT,
	EvaluationAuthenticationMode,
	parseEvaluationConfig,
} from "./_config.ts";
import { DEFAULT_TOOL_EXPOSURE, EvaluationToolExposure } from "./_exposure.ts";
import { EvaluationConfigSetting, EvaluationFailureReason } from "./_failure.ts";

const MODEL_MATRIX = JSON.stringify([
	{ model: "gpt-5.6-sol", reasoningEffort: "high" },
	{ model: "gpt-5.6-terra", reasoningEffort: "medium" },
]);

Deno.test("parseEvaluationConfig parses explicit evaluation settings and bearer authentication", () => {
	const result = parseEvaluationConfig({
		targetUrl: "https://example.com/mcp",
		authToken: "secret-token-value",
		modelMatrixJson: MODEL_MATRIX,
		trialCount: "3",
		codexBin: "/opt/bin/codex-eval",
		timeoutMs: "45000",
		toolExposure: "direct",
	});

	assert(result.isOk());
	assertEquals(result.value.targetUrl.href, "https://example.com/mcp");
	assertEquals(result.value.authentication, {
		mode: EvaluationAuthenticationMode.Bearer,
		token: "secret-token-value",
	});
	assertEquals(result.value.modelMatrix, [
		{ model: "gpt-5.6-sol", reasoningEffort: "high" },
		{ model: "gpt-5.6-terra", reasoningEffort: "medium" },
	]);
	assertEquals(result.value.trialCount, 3);
	assertEquals(result.value.codexBin, "/opt/bin/codex-eval");
	assertEquals(result.value.timeoutMs, 45_000);
	assertEquals(result.value.toolExposure, EvaluationToolExposure.Direct);
});

Deno.test("parseEvaluationConfig defaults non-matrix settings and represents absent authentication explicitly", () => {
	const result = parseEvaluationConfig({
		targetUrl: "http://127.0.0.1:8000/mcp",
		modelMatrixJson: MODEL_MATRIX,
	});

	assert(result.isOk());
	assertEquals(result.value.authentication, { mode: EvaluationAuthenticationMode.None });
	assertEquals(result.value.trialCount, DEFAULT_TRIAL_COUNT);
	assertEquals(result.value.codexBin, DEFAULT_CODEX_BIN);
	assertEquals(result.value.timeoutMs, DEFAULT_TIMEOUT_MS);
	assertEquals(result.value.toolExposure, DEFAULT_TOOL_EXPOSURE);
});

Deno.test("parseEvaluationConfig accepts only deferred or direct tool exposure", () => {
	const directInput = {
		targetUrl: "https://example.com/mcp",
		modelMatrixJson: MODEL_MATRIX,
		toolExposure: "direct",
	};
	const directResult = parseEvaluationConfig(directInput);

	assert(directResult.isOk());
	assertEquals(directResult.value.toolExposure, EvaluationToolExposure.Direct);

	const invalidInput = {
		...directInput,
		toolExposure: "sometimes",
	};
	assertConfigFailure(
		parseEvaluationConfig(invalidInput),
		EvaluationConfigSetting.ToolExposure,
	);
});

Deno.test("parseEvaluationConfig rejects invalid URLs, credentials, executables, and numeric bounds", () => {
	const validInput = {
		targetUrl: "https://example.com/mcp",
		modelMatrixJson: MODEL_MATRIX,
	};

	assertConfigFailure(
		parseEvaluationConfig({ ...validInput, targetUrl: "file:///tmp/server" }),
		EvaluationConfigSetting.TargetUrl,
	);
	assertConfigFailure(
		parseEvaluationConfig({ ...validInput, authToken: "token with spaces" }),
		EvaluationConfigSetting.AuthToken,
	);
	assertConfigFailure(
		parseEvaluationConfig({ ...validInput, codexBin: " codex" }),
		EvaluationConfigSetting.CodexBin,
	);
	for (const trialCount of ["0", "11", "1.5", "not-a-number"]) {
		assertConfigFailure(
			parseEvaluationConfig({ ...validInput, trialCount }),
			EvaluationConfigSetting.TrialCount,
		);
	}
	for (const timeoutMs of ["999", "600001", "1.5", "not-a-number"]) {
		assertConfigFailure(
			parseEvaluationConfig({ ...validInput, timeoutMs }),
			EvaluationConfigSetting.TimeoutMs,
		);
	}
});

Deno.test("parseEvaluationConfig rejects missing, malformed, duplicate, or empty model matrices", () => {
	const targetUrl = "https://example.com/mcp";
	for (
		const modelMatrixJson of [
			undefined,
			"not-json",
			"[]",
			JSON.stringify([{ model: "", reasoningEffort: "high" }]),
			JSON.stringify([
				{ model: "same-model", reasoningEffort: "high" },
				{ model: "same-model", reasoningEffort: "high" },
			]),
		]
	) {
		assertConfigFailure(
			parseEvaluationConfig({ targetUrl, modelMatrixJson }),
			EvaluationConfigSetting.ModelMatrix,
		);
	}
});

function assertConfigFailure(
	result: ReturnType<typeof parseEvaluationConfig>,
	setting: EvaluationConfigSetting,
): void {
	assert(result.isErr());
	assertEquals(result.error.evaluationFailure, EvaluationFailureReason.InvalidConfiguration);
	if (result.error.evaluationFailure === EvaluationFailureReason.InvalidConfiguration) {
		assertEquals(result.error.setting, setting);
	}
	assertInstanceOf(result.error.trace, Error);
	assertEquals(result.error.context, []);
	assertEquals(result.error.trace.message.includes("secret-token-value"), false);
}
