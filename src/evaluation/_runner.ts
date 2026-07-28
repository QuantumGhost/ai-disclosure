import { err, ok, ResultAsync as NeverthrowResultAsync } from "neverthrow";
import { z } from "zod";

import { createErrorContext, type Result, type ResultAsync } from "../result/result.ts";
import { runCodexTrial } from "./_codex.ts";
import type { EvaluationConfig } from "./_config.ts";
import {
	CORPUS_REVISION,
	MODEL_CONTEXT_SELECTION_CASES,
	type ModelContextSelectionCase,
	SelectionExpectation,
	validateSelectionCorpus,
} from "./_corpus.ts";
import { type EvaluationFailure, EvaluationFailureReason } from "./_failure.ts";
import { discoverTargetTool } from "./_preflight.ts";
import {
	buildEvaluationReport,
	type EvaluationReport,
	type EvaluationTrialResult,
	type ModelConfiguration,
	type TrialDescriptor,
	TrialState,
} from "./_report.ts";

type EvaluationRunnerOptions = {
	cwd: string;
	codexHome: string;
	baseEnvironment: Readonly<Record<string, string>>;
	generatedAt: string;
};

export function runModelContextEvaluation(
	config: EvaluationConfig,
	options: EvaluationRunnerOptions,
): ResultAsync<EvaluationReport, EvaluationFailure> {
	return NeverthrowResultAsync.fromSafePromise(runEvaluation(config, options)).andThen((result) => result);
}

async function runEvaluation(
	config: EvaluationConfig,
	options: EvaluationRunnerOptions,
): Promise<Result<EvaluationReport, EvaluationFailure>> {
	const corpusResult = validateSelectionCorpus(MODEL_CONTEXT_SELECTION_CASES);
	if (corpusResult.isErr()) {
		throw corpusResult.error.trace;
	}

	const discoveryResult = await discoverTargetTool({
		targetUrl: config.targetUrl,
		authentication: config.authentication,
		timeoutMs: config.timeoutMs,
	});
	if (discoveryResult.isErr()) {
		return err(discoveryResult.error);
	}

	const authenticationResult = await requireCodexAuthentication(options.codexHome);
	if (authenticationResult.isErr()) {
		return err(authenticationResult.error);
	}

	const trials: EvaluationTrialResult[] = [];
	for (const testCase of corpusResult.value) {
		for (const modelConfiguration of config.modelMatrix) {
			for (let trialIndex = 1; trialIndex <= config.trialCount; trialIndex += 1) {
				const descriptor = createTrialDescriptor(testCase, modelConfiguration, trialIndex);
				const startedAt = performance.now();
				const observationResult = await runCodexTrial({
					cwd: options.cwd,
					codexHome: options.codexHome,
					baseEnvironment: options.baseEnvironment,
					targetUrl: config.targetUrl,
					authentication: config.authentication,
					model: modelConfiguration.model,
					reasoningEffort: modelConfiguration.reasoningEffort,
					prompt: testCase.prompt,
					toolExposure: config.toolExposure,
					codexBin: config.codexBin,
					timeoutMs: config.timeoutMs,
				});
				const durationMs = roundMilliseconds(performance.now() - startedAt);
				if (observationResult.isErr()) {
					trials.push({
						...descriptor,
						trialState: TrialState.OperationalFailure,
						durationMs,
						failure: observationResult.error,
					});
					continue;
				}
				trials.push({
					...descriptor,
					trialState: TrialState.Completed,
					durationMs,
					observation: observationResult.value,
				});
			}
		}
	}

	return ok(buildEvaluationReport({
		generatedAt: options.generatedAt,
		corpusRevision: CORPUS_REVISION,
		targetOrigin: config.targetUrl.origin,
		tool: discoveryResult.value,
		modelMatrix: config.modelMatrix,
		trialCount: config.trialCount,
		timeoutMs: config.timeoutMs,
		toolExposure: config.toolExposure,
		trials,
	}));
}

function requireCodexAuthentication(
	codexHome: string,
): ResultAsync<void, EvaluationFailure> {
	return NeverthrowResultAsync.fromSafePromise(checkCodexAuthentication(codexHome)).andThen((result) => result);
}

async function checkCodexAuthentication(
	codexHome: string,
): Promise<Result<void, EvaluationFailure>> {
	try {
		const authFile = await Deno.stat(`${codexHome}/auth.json`);
		return authFile.isFile ? ok(undefined) : err(codexAuthenticationMissing());
	} catch (error) {
		const notFound = z.instanceof(Deno.errors.NotFound).safeParse(error);
		if (notFound.success) {
			return err(codexAuthenticationMissing());
		}
		throw error;
	}
}

function createTrialDescriptor(
	testCase: ModelContextSelectionCase,
	modelConfiguration: ModelConfiguration,
	trialIndex: number,
): TrialDescriptor {
	const shared = {
		caseId: testCase.id,
		model: modelConfiguration.model,
		reasoningEffort: modelConfiguration.reasoningEffort,
		trialIndex,
	};
	if (testCase.expectation === SelectionExpectation.Call) {
		return {
			...shared,
			category: testCase.category,
			expectation: testCase.expectation,
		};
	}
	return {
		...shared,
		category: testCase.category,
		expectation: testCase.expectation,
	};
}

function codexAuthenticationMissing(): EvaluationFailure {
	return {
		...createErrorContext(new Error("Isolated Codex authentication is missing.")),
		evaluationFailure: EvaluationFailureReason.CodexAuthenticationMissing,
	};
}

function roundMilliseconds(value: number): number {
	return Math.round(value * 1_000) / 1_000;
}
