import { assert, assertEquals } from "@std/assert";

import { createErrorContext } from "../result/result.ts";
import { SelectionCategory, SelectionExpectation } from "./_corpus.ts";
import { EvaluationToolExposure } from "./_exposure.ts";
import { EvaluationFailureReason } from "./_failure.ts";
import {
	aggregateSelectionMetrics,
	buildEvaluationReport,
	classifySelectionTrial,
	ConfusionOutcome,
	EvaluationReportVersion,
	EvaluationRunStatus,
	type EvaluationTrialResult,
	TrialState,
} from "./_report.ts";

Deno.test("classifySelectionTrial separates selection outcomes from strict trial success", () => {
	assertEquals(
		classifySelectionTrial(SelectionExpectation.Call, {
			targetCallCount: 1,
			validTargetResultCount: 1,
		}),
		{ confusionOutcome: ConfusionOutcome.TruePositive, strictPassed: true },
	);
	assertEquals(
		classifySelectionTrial(SelectionExpectation.Call, {
			targetCallCount: 0,
			validTargetResultCount: 0,
		}),
		{ confusionOutcome: ConfusionOutcome.FalseNegative, strictPassed: false },
	);
	assertEquals(
		classifySelectionTrial(SelectionExpectation.DoNotCall, {
			targetCallCount: 1,
			validTargetResultCount: 1,
		}),
		{ confusionOutcome: ConfusionOutcome.FalsePositive, strictPassed: false },
	);
	assertEquals(
		classifySelectionTrial(SelectionExpectation.DoNotCall, {
			targetCallCount: 0,
			validTargetResultCount: 0,
		}),
		{ confusionOutcome: ConfusionOutcome.TrueNegative, strictPassed: true },
	);
	assertEquals(
		classifySelectionTrial(SelectionExpectation.Call, {
			targetCallCount: 2,
			validTargetResultCount: 2,
		}),
		{ confusionOutcome: ConfusionOutcome.TruePositive, strictPassed: false },
	);
});

Deno.test("aggregateSelectionMetrics reports aggregate and per-model confusion matrices", () => {
	const trials: EvaluationTrialResult[] = [
		completedTrial("model-a", "high", SelectionExpectation.Call, 1),
		completedTrial("model-a", "high", SelectionExpectation.Call, 0),
		completedTrial("model-a", "high", SelectionExpectation.DoNotCall, 1),
		completedTrial("model-a", "high", SelectionExpectation.DoNotCall, 0),
		completedTrial("model-b", "medium", SelectionExpectation.Call, 2),
		completedTrial("model-b", "medium", SelectionExpectation.DoNotCall, 0),
	];

	const summary = aggregateSelectionMetrics(trials);

	assertEquals(summary.operationalFailureCount, 0);
	assertEquals(summary.aggregate, {
		observedTrialCount: 6,
		truePositive: 2,
		falseNegative: 1,
		falsePositive: 1,
		trueNegative: 2,
		recall: 2 / 3,
		precision: 2 / 3,
		falsePositiveRate: 1 / 3,
		targetCallCountDistribution: [
			{ targetCallCount: 0, trialCount: 3 },
			{ targetCallCount: 1, trialCount: 2 },
			{ targetCallCount: 2, trialCount: 1 },
		],
	});
	assertEquals(summary.perModel, [
		{
			model: "model-a",
			reasoningEffort: "high",
			metrics: {
				observedTrialCount: 4,
				truePositive: 1,
				falseNegative: 1,
				falsePositive: 1,
				trueNegative: 1,
				recall: 0.5,
				precision: 0.5,
				falsePositiveRate: 0.5,
				targetCallCountDistribution: [
					{ targetCallCount: 0, trialCount: 2 },
					{ targetCallCount: 1, trialCount: 2 },
				],
			},
		},
		{
			model: "model-b",
			reasoningEffort: "medium",
			metrics: {
				observedTrialCount: 2,
				truePositive: 1,
				falseNegative: 0,
				falsePositive: 0,
				trueNegative: 1,
				recall: 1,
				precision: 1,
				falsePositiveRate: 0,
				targetCallCountDistribution: [
					{ targetCallCount: 0, trialCount: 1 },
					{ targetCallCount: 2, trialCount: 1 },
				],
			},
		},
	]);
});

Deno.test("aggregateSelectionMetrics excludes operational failures and uses null for zero denominators", () => {
	const summary = aggregateSelectionMetrics([
		completedTrial("negative-only", "low", SelectionExpectation.DoNotCall, 0),
		operationalFailure("failed-model", "high"),
	]);

	assertEquals(summary.operationalFailureCount, 1);
	assertEquals(summary.aggregate, {
		observedTrialCount: 1,
		truePositive: 0,
		falseNegative: 0,
		falsePositive: 0,
		trueNegative: 1,
		recall: null,
		precision: null,
		falsePositiveRate: 0,
		targetCallCountDistribution: [{ targetCallCount: 0, trialCount: 1 }],
	});
	assertEquals(summary.perModel.at(-1), {
		model: "failed-model",
		reasoningEffort: "high",
		metrics: {
			observedTrialCount: 0,
			truePositive: 0,
			falseNegative: 0,
			falsePositive: 0,
			trueNegative: 0,
			recall: null,
			precision: null,
			falsePositiveRate: null,
			targetCallCountDistribution: [],
		},
	});
});

Deno.test("buildEvaluationReport preserves partial observations and sanitizes operational failures", () => {
	const report = buildEvaluationReport({
		generatedAt: "2026-07-28T00:00:00.000Z",
		corpusRevision: "model-context-selection-v1",
		targetOrigin: "https://example.com",
		tool: {
			name: "get_current_coding_agent_model",
			title: "Get current coding agent model",
			description: "Test metadata snapshot.",
			inputSchema: { type: "object" },
			annotations: { readOnlyHint: true },
		},
		modelMatrix: [{ model: "model-a", reasoningEffort: "high" }],
		trialCount: 1,
		timeoutMs: 30_000,
		toolExposure: EvaluationToolExposure.Deferred,
		trials: [
			completedTrial("model-a", "high", SelectionExpectation.Call, 2),
			operationalFailure("model-a", "high"),
		],
	});

	assertEquals(report.reportVersion, EvaluationReportVersion.V2);
	assertEquals(report.status, EvaluationRunStatus.Failed);
	assertEquals(report.metrics.operationalFailureCount, 1);
	assertEquals(report.totalTargetCallCount, 2);
	assertEquals(report.totalValidTargetResultCount, 2);
	assertEquals(report.trials[0].trialState, TrialState.Completed);
	if (report.trials[0].trialState === TrialState.Completed) {
		assertEquals(report.trials[0].classification, {
			confusionOutcome: ConfusionOutcome.TruePositive,
			strictPassed: false,
		});
	}
	assertEquals(report.trials[1].trialState, TrialState.OperationalFailure);
	if (report.trials[1].trialState === TrialState.OperationalFailure) {
		assertEquals(report.trials[1].failure, {
			evaluationFailure: EvaluationFailureReason.MissingTerminalEvent,
		});
		assertEquals("trace" in report.trials[1].failure, false);
		assertEquals("context" in report.trials[1].failure, false);
	}
});

Deno.test("buildEvaluationReport passes only when every configured trial passes strictly", () => {
	const report = buildEvaluationReport({
		generatedAt: "2026-07-28T00:00:00.000Z",
		corpusRevision: "model-context-selection-v1",
		targetOrigin: "https://example.com",
		tool: {
			name: "get_current_coding_agent_model",
			inputSchema: {},
		},
		modelMatrix: [{ model: "model-a", reasoningEffort: "high" }],
		trialCount: 1,
		timeoutMs: 30_000,
		toolExposure: EvaluationToolExposure.Deferred,
		trials: [
			completedTrial("model-a", "high", SelectionExpectation.Call, 1),
			completedTrial("model-a", "high", SelectionExpectation.DoNotCall, 0),
		],
	});

	assert(
		report.trials.every((trial) => trial.trialState === TrialState.Completed && trial.classification.strictPassed),
	);
	assertEquals(report.status, EvaluationRunStatus.Passed);
});

Deno.test("buildEvaluationReport records direct tool exposure in a version 2 report", () => {
	const reportInput = {
		generatedAt: "2026-07-28T00:00:00.000Z",
		corpusRevision: "model-context-selection-v1",
		targetOrigin: "https://example.com",
		tool: {
			name: "get_current_coding_agent_model",
			inputSchema: {},
		},
		modelMatrix: [{ model: "model-a", reasoningEffort: "high" }],
		trialCount: 1,
		timeoutMs: 30_000,
		toolExposure: EvaluationToolExposure.Direct,
		trials: [completedTrial("model-a", "high", SelectionExpectation.Call, 1)],
	};
	const report = buildEvaluationReport(reportInput);

	assertEquals(report.reportVersion, EvaluationReportVersion.V2);
	assertEquals(report.configuration.toolExposure, EvaluationToolExposure.Direct);
});

function completedTrial(
	model: string,
	reasoningEffort: string,
	expectation: SelectionExpectation,
	targetCallCount: number,
): EvaluationTrialResult {
	const trialFields = {
		trialState: TrialState.Completed,
		caseId: `${model}-${expectation}-${targetCallCount}`,
		model,
		reasoningEffort,
		trialIndex: 1,
		durationMs: 10,
		observation: {
			targetCallCount,
			validTargetResultCount: targetCallCount,
		},
	} as const;
	if (expectation === SelectionExpectation.Call) {
		return {
			...trialFields,
			category: SelectionCategory.Direct,
			expectation,
		};
	}

	return {
		...trialFields,
		category: SelectionCategory.Negative,
		expectation,
	};
}

function operationalFailure(model: string, reasoningEffort: string): EvaluationTrialResult {
	return {
		trialState: TrialState.OperationalFailure,
		caseId: `${model}-failed`,
		category: SelectionCategory.Direct,
		expectation: SelectionExpectation.Call,
		model,
		reasoningEffort,
		trialIndex: 1,
		durationMs: 10,
		failure: {
			...createErrorContext(new Error("Codex output was incomplete.")),
			evaluationFailure: EvaluationFailureReason.MissingTerminalEvent,
		},
	};
}
