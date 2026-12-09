import { type ModelContext, ModelContextState } from "./model_context.ts";

/**
 * The opening tag of the injected model-context block.
 *
 * The policy reads the model from this block only, so the tag is a shared semantic literal owned by this module.
 */
const CONTEXT_TAG_OPEN = "<ai_disclosure_model_context>";

const CONTEXT_TAG_CLOSE = "</ai_disclosure_model_context>";

const FIELD_MODEL = "model:";

const FIELD_REASONING_LEVEL = "reasoning_level:";

const FIELD_REASON = "reason:";

const FIELD_INSTRUCTIONS = "instructions:";

const UNAVAILABLE_MODEL_VALUE = "unavailable";

const KNOWN_INSTRUCTIONS = "Use model verbatim in AI disclosures. Omit reasoning_level unless the user asks.";

const UNKNOWN_REASONING_INSTRUCTIONS =
	"Use model verbatim in AI disclosures. Never invent or mention a reasoning level.";

const UNAVAILABLE_INSTRUCTIONS = "Use the model-free AI disclosure form. Never guess a model.";

/**
 * Renders the injected model-context block.
 *
 * The renderer is pure and reads no ambient state, so one context always produces byte-identical output. Field order,
 * labels, and instruction text are module-local constants, and the block never names a harness, product, or runtime.
 */
export function renderModelContextInjection(context: ModelContext): string {
	switch (context.state) {
		case ModelContextState.Known:
			return [
				CONTEXT_TAG_OPEN,
				`${FIELD_MODEL} ${context.model}`,
				`${FIELD_REASONING_LEVEL} ${context.reasoningLevel}`,
				`${FIELD_INSTRUCTIONS} ${KNOWN_INSTRUCTIONS}`,
				CONTEXT_TAG_CLOSE,
			].join("\n");
		case ModelContextState.UnknownReasoning:
			return [
				CONTEXT_TAG_OPEN,
				`${FIELD_MODEL} ${context.model}`,
				`${FIELD_INSTRUCTIONS} ${UNKNOWN_REASONING_INSTRUCTIONS}`,
				CONTEXT_TAG_CLOSE,
			].join("\n");
		case ModelContextState.Unavailable:
			return [
				CONTEXT_TAG_OPEN,
				`${FIELD_MODEL} ${UNAVAILABLE_MODEL_VALUE}`,
				`${FIELD_REASON} ${context.reason}`,
				`${FIELD_INSTRUCTIONS} ${UNAVAILABLE_INSTRUCTIONS}`,
				CONTEXT_TAG_CLOSE,
			].join("\n");
	}
}
