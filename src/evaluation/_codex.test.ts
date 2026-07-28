import { assertArrayIncludes, assertEquals } from "@std/assert";

import { type EvaluationAuthentication, EvaluationAuthenticationMode } from "./_config.ts";
import {
	buildCodexTrialArgs,
	CODEX_EVALUATION_AUTH_TOKEN_ENVIRONMENT_VARIABLE,
	createCodexTrialEnvironment,
} from "./_codex.ts";
import { EVALUATION_MCP_SERVER_NAME } from "./_events.ts";
import { EvaluationToolExposure } from "./_exposure.ts";

Deno.test("buildCodexTrialArgs creates an ephemeral isolated target-only evaluation", () => {
	const prompt = "Which model is active?\nKeep the answer concise.";
	const args = buildCodexTrialArgs({
		cwd: "/workspace/repository",
		targetUrl: new URL("https://example.com/mcp"),
		authentication: {
			mode: EvaluationAuthenticationMode.Bearer,
			token: "must-not-enter-arguments",
		},
		model: "gpt-5.6-sol",
		reasoningEffort: "high",
		prompt,
		toolExposure: EvaluationToolExposure.Deferred,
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
		"--skip-git-repo-check",
		"-C",
		"/workspace/repository",
		"--json",
		"--model",
		"gpt-5.6-sol",
	]);
	assertArrayIncludes(args, [
		`model_reasoning_effort=${JSON.stringify("high")}`,
		`mcp_servers.${EVALUATION_MCP_SERVER_NAME}.url=${JSON.stringify("https://example.com/mcp")}`,
		`mcp_servers.${EVALUATION_MCP_SERVER_NAME}.bearer_token_env_var=${
			JSON.stringify(CODEX_EVALUATION_AUTH_TOKEN_ENVIRONMENT_VARIABLE)
		}`,
		`mcp_servers.${EVALUATION_MCP_SERVER_NAME}.tools.get_current_coding_agent_model.approval_mode="approve"`,
	]);
	assertEquals(args.at(-1), prompt);
	assertEquals(args.some((argument) => argument.includes("must-not-enter-arguments")), false);
	assertEquals(
		args.filter((argument) => argument.startsWith("mcp_servers."))
			.every((argument) => argument.startsWith(`mcp_servers.${EVALUATION_MCP_SERVER_NAME}.`)),
		true,
	);
});

Deno.test("buildCodexTrialArgs omits bearer configuration when authentication is absent", () => {
	const args = buildCodexTrialArgs({
		cwd: "/workspace/repository",
		targetUrl: new URL("http://127.0.0.1:8000/mcp"),
		authentication: { mode: EvaluationAuthenticationMode.None },
		model: "gpt-5.6-terra",
		reasoningEffort: "medium",
		prompt: "Explain reasoning effort in general.",
		toolExposure: EvaluationToolExposure.Deferred,
	});

	assertEquals(args.some((argument) => argument.includes("bearer_token")), false);
});

Deno.test("buildCodexTrialArgs makes both evaluation namespaces directly model-visible", () => {
	const authentication: EvaluationAuthentication = { mode: EvaluationAuthenticationMode.None };
	const directOptions = {
		cwd: "/workspace/repository",
		targetUrl: new URL("http://127.0.0.1:8000/mcp"),
		authentication,
		model: "gpt-5.6-sol",
		reasoningEffort: "high",
		prompt: "Which model is active?",
		toolExposure: EvaluationToolExposure.Direct,
	};
	const args = buildCodexTrialArgs(directOptions);

	assertArrayIncludes(args, [
		'code_mode.direct_only_tool_namespaces=["mcp__model_context_evaluation","model_context_evaluation"]',
	]);
	assertEquals(args.at(-1), directOptions.prompt);
});

Deno.test("createCodexTrialEnvironment isolates Codex state and allowlists inherited process settings", () => {
	const environment = createCodexTrialEnvironment(
		{
			PATH: "/usr/bin:/bin",
			HTTPS_PROXY: "http://proxy.example:8080",
			NO_PROXY: "localhost",
			HOME: "/Users/developer",
			CODEX_HOME: "/Users/developer/.codex",
			UNRELATED_SECRET: "must-not-propagate",
			[CODEX_EVALUATION_AUTH_TOKEN_ENVIRONMENT_VARIABLE]: "stale-token",
		},
		"/workspace/repository/temp/codex",
		{
			mode: EvaluationAuthenticationMode.Bearer,
			token: "evaluation-token",
		},
	);

	assertEquals(environment, {
		PATH: "/usr/bin:/bin",
		HTTPS_PROXY: "http://proxy.example:8080",
		NO_PROXY: "localhost",
		CODEX_HOME: "/workspace/repository/temp/codex",
		HOME: "/workspace/repository/temp/codex",
		[CODEX_EVALUATION_AUTH_TOKEN_ENVIRONMENT_VARIABLE]: "evaluation-token",
	});
	assertEquals("UNRELATED_SECRET" in environment, false);
	assertEquals(JSON.stringify(environment).includes("must-not-propagate"), false);
});

Deno.test("createCodexTrialEnvironment removes stale evaluation credentials in unauthenticated mode", () => {
	const environment = createCodexTrialEnvironment(
		{
			PATH: "/usr/bin:/bin",
			[CODEX_EVALUATION_AUTH_TOKEN_ENVIRONMENT_VARIABLE]: "stale-token",
		},
		"/workspace/repository/temp/codex",
		{ mode: EvaluationAuthenticationMode.None },
	);

	assertEquals(environment, {
		PATH: "/usr/bin:/bin",
		CODEX_HOME: "/workspace/repository/temp/codex",
		HOME: "/workspace/repository/temp/codex",
	});
});
