import { CURRENT_CODING_AGENT_MODEL_TOOL_NAME } from "../mcp/protocol.ts";
import { createErrorContext, type Result, type ResultAsync } from "../result/result.ts";
import { type EvaluationAuthentication, EvaluationAuthenticationMode } from "./_config.ts";
import { EvaluationToolExposure } from "./_exposure.ts";
import { EVALUATION_MCP_SERVER_NAME, parseCodexEventStream, type SelectionObservation } from "./_events.ts";
import { type EvaluationFailure, EvaluationFailureReason } from "./_failure.ts";
import { err, ResultAsync as NeverthrowResultAsync } from "neverthrow";
import { z } from "zod";

export const CODEX_EVALUATION_AUTH_TOKEN_ENVIRONMENT_VARIABLE = "MODEL_CONTEXT_EVALUATION_AUTH_TOKEN";

const EVALUATION_MCP_DIRECT_NAMESPACES = [
	`mcp__${EVALUATION_MCP_SERVER_NAME}`,
	EVALUATION_MCP_SERVER_NAME,
] as const;

export const CODEX_INHERITED_ENVIRONMENT_VARIABLES = [
	"PATH",
	"TMPDIR",
	"TMP",
	"TEMP",
	"HTTP_PROXY",
	"HTTPS_PROXY",
	"ALL_PROXY",
	"NO_PROXY",
	"http_proxy",
	"https_proxy",
	"all_proxy",
	"no_proxy",
	"SSL_CERT_FILE",
	"SSL_CERT_DIR",
] as const;

type CodexTrialArgsOptions = {
	cwd: string;
	targetUrl: URL;
	authentication: EvaluationAuthentication;
	model: string;
	reasoningEffort: string;
	prompt: string;
	toolExposure: EvaluationToolExposure;
};

type CodexTrialOptions = CodexTrialArgsOptions & {
	codexBin: string;
	codexHome: string;
	baseEnvironment: Readonly<Record<string, string>>;
	timeoutMs: number;
};

export function buildCodexTrialArgs(options: CodexTrialArgsOptions): string[] {
	const args = [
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
		options.cwd,
		"--json",
		"--model",
		options.model,
		"-c",
		`model_reasoning_effort=${JSON.stringify(options.reasoningEffort)}`,
		"-c",
		`mcp_servers.${EVALUATION_MCP_SERVER_NAME}.url=${JSON.stringify(options.targetUrl.href)}`,
	];
	if (options.toolExposure === EvaluationToolExposure.Direct) {
		args.push(
			"-c",
			`code_mode.direct_only_tool_namespaces=${JSON.stringify(EVALUATION_MCP_DIRECT_NAMESPACES)}`,
		);
	}
	if (options.authentication.mode === EvaluationAuthenticationMode.Bearer) {
		args.push(
			"-c",
			`mcp_servers.${EVALUATION_MCP_SERVER_NAME}.bearer_token_env_var=${
				JSON.stringify(CODEX_EVALUATION_AUTH_TOKEN_ENVIRONMENT_VARIABLE)
			}`,
		);
	}
	args.push(
		"-c",
		`mcp_servers.${EVALUATION_MCP_SERVER_NAME}.tools.${CURRENT_CODING_AGENT_MODEL_TOOL_NAME}.approval_mode="approve"`,
		options.prompt,
	);
	return args;
}

export function createCodexTrialEnvironment(
	baseEnvironment: Readonly<Record<string, string>>,
	codexHome: string,
	authentication: EvaluationAuthentication,
): Record<string, string> {
	const environment: Record<string, string> = {};
	for (const variable of CODEX_INHERITED_ENVIRONMENT_VARIABLES) {
		const value = baseEnvironment[variable];
		if (value !== undefined) {
			environment[variable] = value;
		}
	}
	environment.CODEX_HOME = codexHome;
	environment.HOME = codexHome;
	if (authentication.mode === EvaluationAuthenticationMode.Bearer) {
		environment[CODEX_EVALUATION_AUTH_TOKEN_ENVIRONMENT_VARIABLE] = authentication.token;
	}
	return environment;
}

export function runCodexTrial(
	options: CodexTrialOptions,
): ResultAsync<SelectionObservation, EvaluationFailure> {
	return NeverthrowResultAsync.fromSafePromise(runCodexTrialProcess(options)).andThen((result) => result);
}

async function runCodexTrialProcess(
	options: CodexTrialOptions,
): Promise<Result<SelectionObservation, EvaluationFailure>> {
	const abortController = new AbortController();
	const timeoutId = setTimeout(() => abortController.abort(), options.timeoutMs);
	try {
		const output = await new Deno.Command(options.codexBin, {
			args: buildCodexTrialArgs(options),
			cwd: options.cwd,
			env: createCodexTrialEnvironment(
				options.baseEnvironment,
				options.codexHome,
				options.authentication,
			),
			clearEnv: true,
			stdout: "piped",
			stderr: "null",
			signal: abortController.signal,
		}).output();
		if (abortController.signal.aborted) {
			return err(codexTimeoutFailure(options.timeoutMs));
		}
		if (!output.success) {
			return err({
				...createErrorContext(new Error("Codex evaluation process exited unsuccessfully.")),
				evaluationFailure: EvaluationFailureReason.CodexProcessFailed,
				exitCode: output.code,
			});
		}

		return parseCodexEventStream(new TextDecoder().decode(output.stdout));
	} catch (error) {
		const expectedProcessFailure = z.union([
			z.instanceof(Deno.errors.NotFound),
			z.instanceof(Deno.errors.PermissionDenied),
		]).safeParse(error);
		if (expectedProcessFailure.success) {
			return err({
				...createErrorContext(new Error("Codex evaluation process is unavailable.")),
				evaluationFailure: EvaluationFailureReason.CodexProcessUnavailable,
			});
		}
		const abortFailure = z.instanceof(DOMException).refine((failure) => failure.name === "AbortError").safeParse(
			error,
		);
		if (abortFailure.success || abortController.signal.aborted) {
			return err(codexTimeoutFailure(options.timeoutMs));
		}
		throw error;
	} finally {
		clearTimeout(timeoutId);
	}
}

function codexTimeoutFailure(timeoutMs: number): EvaluationFailure {
	return {
		...createErrorContext(new Error("Codex evaluation process timed out.")),
		evaluationFailure: EvaluationFailureReason.CodexProcessTimedOut,
		timeoutMs,
	};
}
