import { err, ok } from "neverthrow";
import { z } from "zod";

import { createErrorContext, type Result } from "../result/result.ts";
import { DEFAULT_TOOL_EXPOSURE, EvaluationToolExposure } from "./_exposure.ts";
import { EvaluationConfigSetting, type EvaluationFailure, EvaluationFailureReason } from "./_failure.ts";
import type { ModelConfiguration } from "./_report.ts";

export const DEFAULT_CODEX_BIN = "codex";
export const DEFAULT_TRIAL_COUNT = 1;
export const DEFAULT_TIMEOUT_MS = 120_000;

const MAX_MODEL_CONFIGURATIONS = 8;
const MAX_TRIAL_COUNT = 10;
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 600_000;

export enum EvaluationAuthenticationMode {
	Bearer = "bearer",
	None = "none",
}

export type EvaluationAuthentication =
	| { mode: EvaluationAuthenticationMode.None }
	| { mode: EvaluationAuthenticationMode.Bearer; token: string };

export type EvaluationConfigInput = {
	targetUrl?: string;
	authToken?: string;
	modelMatrixJson?: string;
	trialCount?: string;
	codexBin?: string;
	timeoutMs?: string;
	toolExposure?: string;
};

export type EvaluationConfig = {
	targetUrl: URL;
	authentication: EvaluationAuthentication;
	modelMatrix: readonly ModelConfiguration[];
	trialCount: number;
	codexBin: string;
	timeoutMs: number;
	toolExposure: EvaluationToolExposure;
};

const TargetUrlSchema = z.string().url().refine((value) => {
	const protocol = new URL(value).protocol;
	return protocol === "http:" || protocol === "https:";
}).transform((value) => new URL(value));

const EvaluationConfigFieldsSchema = z.object({
	targetUrl: TargetUrlSchema,
	authToken: z.string().min(1).regex(/^\S+$/).optional(),
	trialCount: z.coerce.number().int().min(1).max(MAX_TRIAL_COUNT).default(DEFAULT_TRIAL_COUNT),
	codexBin: z.string().min(1).refine((value) => value.trim() === value).default(DEFAULT_CODEX_BIN),
	timeoutMs: z.coerce.number().int().min(MIN_TIMEOUT_MS).max(MAX_TIMEOUT_MS).default(DEFAULT_TIMEOUT_MS),
	toolExposure: z.nativeEnum(EvaluationToolExposure).default(DEFAULT_TOOL_EXPOSURE),
});

const ModelConfigurationSchema = z.object({
	model: z.string().trim().min(1),
	reasoningEffort: z.string().trim().min(1),
}).strict();

const ModelMatrixSchema = z.array(ModelConfigurationSchema).min(1).max(MAX_MODEL_CONFIGURATIONS).superRefine(
	(modelMatrix, refinementContext) => {
		const configurations = new Set<string>();
		for (const configuration of modelMatrix) {
			const key = JSON.stringify([configuration.model, configuration.reasoningEffort]);
			if (configurations.has(key)) {
				refinementContext.addIssue({
					code: z.ZodIssueCode.custom,
					message: "Model configurations must be unique.",
				});
				return;
			}
			configurations.add(key);
		}
	},
);

export function parseEvaluationConfig(
	input: EvaluationConfigInput,
): Result<EvaluationConfig, EvaluationFailure> {
	const parsedFields = EvaluationConfigFieldsSchema.safeParse(input);
	if (!parsedFields.success) {
		return err(invalidConfigurationFailure(configSettingFromPath(parsedFields.error.issues[0]?.path[0])));
	}

	if (input.modelMatrixJson === undefined) {
		return err(invalidConfigurationFailure(EvaluationConfigSetting.ModelMatrix));
	}

	let parsedModelMatrix: ReturnType<typeof ModelMatrixSchema.safeParse>;
	try {
		parsedModelMatrix = ModelMatrixSchema.safeParse(JSON.parse(input.modelMatrixJson));
	} catch (error) {
		const syntaxError = z.instanceof(SyntaxError).safeParse(error);
		if (syntaxError.success) {
			return err(invalidConfigurationFailure(EvaluationConfigSetting.ModelMatrix));
		}
		throw error;
	}
	if (!parsedModelMatrix.success) {
		return err(invalidConfigurationFailure(EvaluationConfigSetting.ModelMatrix));
	}

	return ok({
		targetUrl: parsedFields.data.targetUrl,
		authentication: parsedFields.data.authToken === undefined
			? { mode: EvaluationAuthenticationMode.None }
			: { mode: EvaluationAuthenticationMode.Bearer, token: parsedFields.data.authToken },
		modelMatrix: parsedModelMatrix.data,
		trialCount: parsedFields.data.trialCount,
		codexBin: parsedFields.data.codexBin,
		timeoutMs: parsedFields.data.timeoutMs,
		toolExposure: parsedFields.data.toolExposure,
	});
}

function configSettingFromPath(path: string | number | undefined): EvaluationConfigSetting {
	switch (path) {
		case "targetUrl":
			return EvaluationConfigSetting.TargetUrl;
		case "authToken":
			return EvaluationConfigSetting.AuthToken;
		case "trialCount":
			return EvaluationConfigSetting.TrialCount;
		case "codexBin":
			return EvaluationConfigSetting.CodexBin;
		case "timeoutMs":
			return EvaluationConfigSetting.TimeoutMs;
		case "toolExposure":
			return EvaluationConfigSetting.ToolExposure;
	}

	throw new Error("Evaluation configuration schema produced an unrecognized issue path.");
}

function invalidConfigurationFailure(setting: EvaluationConfigSetting): EvaluationFailure {
	return {
		...createErrorContext(new Error("Model-context evaluation configuration is invalid.")),
		evaluationFailure: EvaluationFailureReason.InvalidConfiguration,
		setting,
	};
}
