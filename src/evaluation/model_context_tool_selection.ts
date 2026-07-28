import { z } from "zod";

import { CODEX_INHERITED_ENVIRONMENT_VARIABLES } from "./_codex.ts";
import { parseEvaluationConfig } from "./_config.ts";
import { EvaluationConfigSetting } from "./_failure.ts";
import { EvaluationRunStatus, projectEvaluationFailure } from "./_report.ts";
import { runModelContextEvaluation } from "./_runner.ts";

if (import.meta.main) {
	try {
		await runEvaluationCommand();
	} catch (error) {
		const unexpectedError = z.instanceof(Error).safeParse(error);
		console.error(unexpectedError.success ? unexpectedError.data : "Unexpected non-Error evaluation failure.");
		Deno.exitCode = 1;
	}
}

async function runEvaluationCommand(): Promise<void> {
	const configResult = parseEvaluationConfig({
		targetUrl: Deno.env.get(EvaluationConfigSetting.TargetUrl),
		authToken: Deno.env.get(EvaluationConfigSetting.AuthToken),
		modelMatrixJson: Deno.env.get(EvaluationConfigSetting.ModelMatrix),
		trialCount: Deno.env.get(EvaluationConfigSetting.TrialCount),
		codexBin: Deno.env.get(EvaluationConfigSetting.CodexBin),
		timeoutMs: Deno.env.get(EvaluationConfigSetting.TimeoutMs),
		toolExposure: Deno.env.get(EvaluationConfigSetting.ToolExposure),
	});
	if (configResult.isErr()) {
		console.error(JSON.stringify(projectEvaluationFailure(configResult.error)));
		Deno.exitCode = 1;
		return;
	}

	const cwd = Deno.cwd();
	const evaluationResult = await runModelContextEvaluation(configResult.value, {
		cwd,
		codexHome: `${cwd}/temp/codex`,
		baseEnvironment: readCodexBaseEnvironment(),
		generatedAt: new Date().toISOString(),
	});
	if (evaluationResult.isErr()) {
		console.error(JSON.stringify(projectEvaluationFailure(evaluationResult.error)));
		Deno.exitCode = 1;
		return;
	}

	console.log(JSON.stringify(evaluationResult.value, null, 2));
	if (evaluationResult.value.status === EvaluationRunStatus.Failed) {
		Deno.exitCode = 1;
	}
}

function readCodexBaseEnvironment(): Record<string, string> {
	const environment: Record<string, string> = {};
	for (const variable of CODEX_INHERITED_ENVIRONMENT_VARIABLES) {
		const value = Deno.env.get(variable);
		if (value !== undefined) {
			environment[variable] = value;
		}
	}
	return environment;
}
