import { type ModelContextSelectionCase, SelectionExpectation } from "./_corpus.ts";
import type { SelectionObservation } from "./_events.ts";
import type { EvaluationToolExposure } from "./_exposure.ts";
import { type EvaluationConfigSetting, type EvaluationFailure, EvaluationFailureReason } from "./_failure.ts";
import type { JsonObject } from "./_json.ts";

export enum ConfusionOutcome {
	FalseNegative = "false_negative",
	FalsePositive = "false_positive",
	TrueNegative = "true_negative",
	TruePositive = "true_positive",
}

export enum TrialState {
	Completed = "completed",
	OperationalFailure = "operational_failure",
}

export enum EvaluationReportVersion {
	V1 = "1",
	V2 = "2",
}

export enum EvaluationRunStatus {
	Failed = "failed",
	Passed = "passed",
}

type CaseClassification<TCase> = TCase extends ModelContextSelectionCase ? Pick<TCase, "category" | "expectation">
	: never;

export type TrialDescriptor = CaseClassification<ModelContextSelectionCase> & {
	caseId: string;
	model: string;
	reasoningEffort: string;
	trialIndex: number;
};

type TrialResultBase = TrialDescriptor & {
	durationMs: number;
};

export type CompletedTrialResult = TrialResultBase & {
	trialState: TrialState.Completed;
	observation: SelectionObservation;
};

export type OperationalFailureTrialResult = TrialResultBase & {
	trialState: TrialState.OperationalFailure;
	failure: EvaluationFailure;
};

export type EvaluationTrialResult = CompletedTrialResult | OperationalFailureTrialResult;

export type TrialClassification = {
	confusionOutcome: ConfusionOutcome;
	strictPassed: boolean;
};

export type SelectionMetrics = {
	observedTrialCount: number;
	truePositive: number;
	falseNegative: number;
	falsePositive: number;
	trueNegative: number;
	recall: number | null;
	precision: number | null;
	falsePositiveRate: number | null;
	targetCallCountDistribution: Array<{
		targetCallCount: number;
		trialCount: number;
	}>;
};

export type ToolAnnotationsSnapshot = {
	title?: string;
	readOnlyHint?: boolean;
	destructiveHint?: boolean;
	idempotentHint?: boolean;
	openWorldHint?: boolean;
};

export type ToolMetadataSnapshot = {
	name: string;
	title?: string;
	description?: string;
	inputSchema: JsonObject;
	annotations?: ToolAnnotationsSnapshot;
};

export type ModelConfiguration = {
	model: string;
	reasoningEffort: string;
};

export type EvaluationReportInput = {
	generatedAt: string;
	corpusRevision: string;
	targetOrigin: string;
	tool: ToolMetadataSnapshot;
	modelMatrix: readonly ModelConfiguration[];
	trialCount: number;
	timeoutMs: number;
	toolExposure: EvaluationToolExposure;
	trials: readonly EvaluationTrialResult[];
};

export type EvaluationFailureSnapshot =
	| {
		evaluationFailure: EvaluationFailureReason.InvalidConfiguration;
		setting: EvaluationConfigSetting;
	}
	| {
		evaluationFailure:
			| EvaluationFailureReason.CodexAuthenticationMissing
			| EvaluationFailureReason.CodexProcessUnavailable
			| EvaluationFailureReason.DiscoveryFailed
			| EvaluationFailureReason.InvalidToolMetadata
			| EvaluationFailureReason.MissingTerminalEvent
			| EvaluationFailureReason.TargetToolMissing;
	}
	| {
		evaluationFailure: EvaluationFailureReason.CodexProcessFailed;
		exitCode: number;
	}
	| {
		evaluationFailure: EvaluationFailureReason.CodexProcessTimedOut;
		timeoutMs: number;
	}
	| {
		evaluationFailure:
			| EvaluationFailureReason.CodexTurnFailed
			| EvaluationFailureReason.InvalidCodexEvent
			| EvaluationFailureReason.InvalidTargetEvent
			| EvaluationFailureReason.TargetCallFailed;
		lineNumber: number;
	};

type EvaluationReportTrialBase = TrialDescriptor & {
	durationMs: number;
};

type CompletedReportTrial = EvaluationReportTrialBase & {
	trialState: TrialState.Completed;
	observation: SelectionObservation;
	classification: TrialClassification;
};

type OperationalFailureReportTrial = EvaluationReportTrialBase & {
	trialState: TrialState.OperationalFailure;
	failure: EvaluationFailureSnapshot;
};

export type EvaluationReport = {
	reportVersion: EvaluationReportVersion.V2;
	generatedAt: string;
	corpusRevision: string;
	targetOrigin: string;
	tool: ToolMetadataSnapshot;
	configuration: {
		modelMatrix: readonly ModelConfiguration[];
		trialCount: number;
		timeoutMs: number;
		toolExposure: EvaluationToolExposure;
	};
	trials: Array<CompletedReportTrial | OperationalFailureReportTrial>;
	metrics: ReturnType<typeof aggregateSelectionMetrics>;
	totalTargetCallCount: number;
	totalValidTargetResultCount: number;
	status: EvaluationRunStatus;
};

export function classifySelectionTrial(
	expectation: SelectionExpectation,
	observation: SelectionObservation,
): TrialClassification {
	const selected = observation.targetCallCount > 0;
	if (expectation === SelectionExpectation.Call) {
		return {
			confusionOutcome: selected ? ConfusionOutcome.TruePositive : ConfusionOutcome.FalseNegative,
			strictPassed: observation.targetCallCount === 1 && observation.validTargetResultCount === 1,
		};
	}

	return {
		confusionOutcome: selected ? ConfusionOutcome.FalsePositive : ConfusionOutcome.TrueNegative,
		strictPassed: observation.targetCallCount === 0 && observation.validTargetResultCount === 0,
	};
}

export function aggregateSelectionMetrics(trials: readonly EvaluationTrialResult[]): {
	aggregate: SelectionMetrics;
	perModel: Array<ModelConfiguration & { metrics: SelectionMetrics }>;
	operationalFailureCount: number;
} {
	const completedTrials = trials.filter(
		(trial): trial is CompletedTrialResult => trial.trialState === TrialState.Completed,
	);
	const groupedTrials = new Map<string, {
		configuration: ModelConfiguration;
		trials: CompletedTrialResult[];
	}>();
	for (const trial of trials) {
		const key = JSON.stringify([trial.model, trial.reasoningEffort]);
		const group = groupedTrials.get(key) ?? {
			configuration: {
				model: trial.model,
				reasoningEffort: trial.reasoningEffort,
			},
			trials: [],
		};
		if (trial.trialState === TrialState.Completed) {
			group.trials.push(trial);
		}
		groupedTrials.set(key, group);
	}

	return {
		aggregate: calculateSelectionMetrics(completedTrials),
		perModel: [...groupedTrials.values()].map(({ configuration, trials: modelTrials }) => ({
			...configuration,
			metrics: calculateSelectionMetrics(modelTrials),
		})),
		operationalFailureCount: trials.length - completedTrials.length,
	};
}

export function buildEvaluationReport(input: EvaluationReportInput): EvaluationReport {
	const trials = input.trials.map((trial): CompletedReportTrial | OperationalFailureReportTrial => {
		if (trial.trialState === TrialState.OperationalFailure) {
			const { failure, ...trialFields } = trial;
			return {
				...trialFields,
				failure: projectEvaluationFailure(failure),
			};
		}

		return {
			...trial,
			classification: classifySelectionTrial(trial.expectation, trial.observation),
		};
	});
	const metrics = aggregateSelectionMetrics(input.trials);
	const completedTrials = input.trials.filter(
		(trial): trial is CompletedTrialResult => trial.trialState === TrialState.Completed,
	);
	const allStrictTrialsPassed = trials.every((trial) =>
		trial.trialState === TrialState.Completed && trial.classification.strictPassed
	);

	return {
		reportVersion: EvaluationReportVersion.V2,
		generatedAt: input.generatedAt,
		corpusRevision: input.corpusRevision,
		targetOrigin: input.targetOrigin,
		tool: input.tool,
		configuration: {
			modelMatrix: input.modelMatrix,
			trialCount: input.trialCount,
			timeoutMs: input.timeoutMs,
			toolExposure: input.toolExposure,
		},
		trials,
		metrics,
		totalTargetCallCount: completedTrials.reduce(
			(total, trial) => total + trial.observation.targetCallCount,
			0,
		),
		totalValidTargetResultCount: completedTrials.reduce(
			(total, trial) => total + trial.observation.validTargetResultCount,
			0,
		),
		status: allStrictTrialsPassed ? EvaluationRunStatus.Passed : EvaluationRunStatus.Failed,
	};
}

function calculateSelectionMetrics(trials: readonly CompletedTrialResult[]): SelectionMetrics {
	let truePositive = 0;
	let falseNegative = 0;
	let falsePositive = 0;
	let trueNegative = 0;
	const callCounts = new Map<number, number>();

	for (const trial of trials) {
		const classification = classifySelectionTrial(trial.expectation, trial.observation);
		switch (classification.confusionOutcome) {
			case ConfusionOutcome.TruePositive:
				truePositive += 1;
				break;
			case ConfusionOutcome.FalseNegative:
				falseNegative += 1;
				break;
			case ConfusionOutcome.FalsePositive:
				falsePositive += 1;
				break;
			case ConfusionOutcome.TrueNegative:
				trueNegative += 1;
				break;
		}
		callCounts.set(
			trial.observation.targetCallCount,
			(callCounts.get(trial.observation.targetCallCount) ?? 0) + 1,
		);
	}

	return {
		observedTrialCount: trials.length,
		truePositive,
		falseNegative,
		falsePositive,
		trueNegative,
		recall: divideOrNull(truePositive, truePositive + falseNegative),
		precision: divideOrNull(truePositive, truePositive + falsePositive),
		falsePositiveRate: divideOrNull(falsePositive, falsePositive + trueNegative),
		targetCallCountDistribution: [...callCounts.entries()]
			.sort(([left], [right]) => left - right)
			.map(([targetCallCount, trialCount]) => ({ targetCallCount, trialCount })),
	};
}

function divideOrNull(numerator: number, denominator: number): number | null {
	return denominator === 0 ? null : numerator / denominator;
}

export function projectEvaluationFailure(failure: EvaluationFailure): EvaluationFailureSnapshot {
	switch (failure.evaluationFailure) {
		case EvaluationFailureReason.InvalidConfiguration:
			return {
				evaluationFailure: failure.evaluationFailure,
				setting: failure.setting,
			};
		case EvaluationFailureReason.CodexProcessFailed:
			return {
				evaluationFailure: failure.evaluationFailure,
				exitCode: failure.exitCode,
			};
		case EvaluationFailureReason.CodexProcessTimedOut:
			return {
				evaluationFailure: failure.evaluationFailure,
				timeoutMs: failure.timeoutMs,
			};
		case EvaluationFailureReason.CodexTurnFailed:
		case EvaluationFailureReason.InvalidCodexEvent:
		case EvaluationFailureReason.InvalidTargetEvent:
		case EvaluationFailureReason.TargetCallFailed:
			return {
				evaluationFailure: failure.evaluationFailure,
				lineNumber: failure.lineNumber,
			};
		case EvaluationFailureReason.CodexAuthenticationMissing:
		case EvaluationFailureReason.CodexProcessUnavailable:
		case EvaluationFailureReason.DiscoveryFailed:
		case EvaluationFailureReason.InvalidToolMetadata:
		case EvaluationFailureReason.MissingTerminalEvent:
		case EvaluationFailureReason.TargetToolMissing:
			return { evaluationFailure: failure.evaluationFailure };
	}
}
