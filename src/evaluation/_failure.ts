import type { ErrorContext } from "../result/result.ts";

export enum EvaluationConfigSetting {
	AuthToken = "MODEL_CONTEXT_EVAL_AUTH_TOKEN",
	CodexBin = "MODEL_CONTEXT_EVAL_CODEX_BIN",
	ModelMatrix = "MODEL_CONTEXT_EVAL_MATRIX",
	TargetUrl = "MODEL_CONTEXT_EVAL_URL",
	TimeoutMs = "MODEL_CONTEXT_EVAL_TIMEOUT_MS",
	ToolExposure = "MODEL_CONTEXT_EVAL_TOOL_EXPOSURE",
	TrialCount = "MODEL_CONTEXT_EVAL_TRIALS",
}

export enum EvaluationFailureReason {
	CodexAuthenticationMissing = "codex_authentication_missing",
	CodexProcessFailed = "codex_process_failed",
	CodexProcessTimedOut = "codex_process_timed_out",
	CodexProcessUnavailable = "codex_process_unavailable",
	CodexTurnFailed = "codex_turn_failed",
	DiscoveryFailed = "discovery_failed",
	InvalidCodexEvent = "invalid_codex_event",
	InvalidConfiguration = "invalid_configuration",
	InvalidTargetEvent = "invalid_target_event",
	InvalidToolMetadata = "invalid_tool_metadata",
	MissingTerminalEvent = "missing_terminal_event",
	TargetCallFailed = "target_call_failed",
	TargetToolMissing = "target_tool_missing",
}

export type EvaluationFailure =
	& ErrorContext
	& (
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
		}
	);
