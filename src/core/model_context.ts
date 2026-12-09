/**
 * The closed set of model-context states.
 *
 * `known` carries a model and a reasoning level, `unknown_reasoning` carries a usable model without a reasoning level,
 * and `unavailable` carries neither because no explicit single model exists for the invocation.
 */
export enum ModelContextState {
	Known = "known",
	UnknownReasoning = "unknown_reasoning",
	Unavailable = "unavailable",
}

/**
 * Why a usable model carries no reasoning level.
 */
export enum UnknownReasoningReason {
	NotReported = "reasoning_level_not_reported",
}

/**
 * Why no explicit single model is available.
 */
export enum UnavailableReason {
	Auto = "auto",
	BattleMode = "battle_mode",
	Missing = "missing",
}

/**
 * The literal model value a harness reports when it routes between models instead of naming one.
 */
const AUTO_MODEL_VALUE = "auto";

/**
 * A context with a usable model and a reported reasoning level.
 */
interface KnownModelContext {
	readonly state: ModelContextState.Known;
	readonly model: string;
	readonly reasoningLevel: string;
}

/**
 * A context with a usable model and no reasoning level.
 */
interface UnknownReasoningModelContext {
	readonly state: ModelContextState.UnknownReasoning;
	readonly model: string;
	readonly reasoningLevel: null;
	readonly reason: UnknownReasoningReason;
}

/**
 * A context with no explicit single model.
 */
interface UnavailableModelContext {
	readonly state: ModelContextState.Unavailable;
	readonly model: null;
	readonly reasoningLevel: null;
	readonly reason: UnavailableReason;
}

/**
 * A model context whose valid fields depend on its state discriminator.
 *
 * Every value is produced by `normalizeModelContext`, so the invariants of each variant hold by construction.
 */
export type ModelContext = KnownModelContext | UnknownReasoningModelContext | UnavailableModelContext;

/**
 * The raw values a harness reports before normalization.
 *
 * A harness that reports nothing uses `null`; nothing in this shape may be inferred from ambient state.
 */
interface ReportedModelContext {
	readonly model: string | null;
	readonly reasoningLevel: string | null;
	readonly battleMode: boolean;
}

function nonBlankOrNull(value: string | null): string | null {
	if (value === null) {
		return null;
	}
	return value.trim().length === 0 ? null : value;
}

function isAutoModelValue(model: string): boolean {
	return model.trim().toLowerCase() === AUTO_MODEL_VALUE;
}

/**
 * Normalizes the values a harness reported into exactly one model-context state.
 *
 * Battle mode wins because a battle-mode invocation has no single model, then a missing model, then the routing
 * policy value `auto`, which names no model either. Every other reported value is preserved verbatim and only the
 * reasoning level decides between `known` and `unknown_reasoning`.
 */
export function normalizeModelContext(reported: ReportedModelContext): ModelContext {
	if (reported.battleMode) {
		return {
			state: ModelContextState.Unavailable,
			model: null,
			reasoningLevel: null,
			reason: UnavailableReason.BattleMode,
		};
	}

	const model = nonBlankOrNull(reported.model);
	if (model === null) {
		return {
			state: ModelContextState.Unavailable,
			model: null,
			reasoningLevel: null,
			reason: UnavailableReason.Missing,
		};
	}
	if (isAutoModelValue(model)) {
		return {
			state: ModelContextState.Unavailable,
			model: null,
			reasoningLevel: null,
			reason: UnavailableReason.Auto,
		};
	}

	const reasoningLevel = nonBlankOrNull(reported.reasoningLevel);
	if (reasoningLevel === null) {
		return {
			state: ModelContextState.UnknownReasoning,
			model,
			reasoningLevel: null,
			reason: UnknownReasoningReason.NotReported,
		};
	}

	return { state: ModelContextState.Known, model, reasoningLevel };
}
