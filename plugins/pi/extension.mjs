// src/core/model_context.ts
var AUTO_MODEL_VALUE = "auto";
function nonBlankOrNull(value) {
  if (value === null) {
    return null;
  }
  return value.trim().length === 0 ? null : value;
}
function isAutoModelValue(model) {
  return model.trim().toLowerCase() === AUTO_MODEL_VALUE;
}
function normalizeModelContext(reported) {
  if (reported.battleMode) {
    return {
      state: "unavailable" /* Unavailable */,
      model: null,
      reasoningLevel: null,
      reason: "battle_mode" /* BattleMode */
    };
  }
  const model = nonBlankOrNull(reported.model);
  if (model === null) {
    return {
      state: "unavailable" /* Unavailable */,
      model: null,
      reasoningLevel: null,
      reason: "missing" /* Missing */
    };
  }
  if (isAutoModelValue(model)) {
    return {
      state: "unavailable" /* Unavailable */,
      model: null,
      reasoningLevel: null,
      reason: "auto" /* Auto */
    };
  }
  const reasoningLevel = nonBlankOrNull(reported.reasoningLevel);
  if (reasoningLevel === null) {
    return {
      state: "unknown_reasoning" /* UnknownReasoning */,
      model,
      reasoningLevel: null,
      reason: "reasoning_level_not_reported" /* NotReported */
    };
  }
  return { state: "known" /* Known */, model, reasoningLevel };
}

// src/core/injection.ts
var CONTEXT_TAG_OPEN = "<ai_disclosure_model_context>";
var CONTEXT_TAG_CLOSE = "</ai_disclosure_model_context>";
var FIELD_MODEL = "model:";
var FIELD_REASONING_LEVEL = "reasoning_level:";
var FIELD_REASON = "reason:";
var FIELD_INSTRUCTIONS = "instructions:";
var UNAVAILABLE_MODEL_VALUE = "unavailable";
var KNOWN_INSTRUCTIONS = "Use model verbatim in AI disclosures. Omit reasoning_level unless the user asks.";
var UNKNOWN_REASONING_INSTRUCTIONS = "Use model verbatim in AI disclosures. Never invent or mention a reasoning level.";
var UNAVAILABLE_INSTRUCTIONS = "Use the model-free AI disclosure form. Never guess a model.";
function renderModelContextInjection(context) {
  switch (context.state) {
    case "known" /* Known */:
      return [
        CONTEXT_TAG_OPEN,
        `${FIELD_MODEL} ${context.model}`,
        `${FIELD_REASONING_LEVEL} ${context.reasoningLevel}`,
        `${FIELD_INSTRUCTIONS} ${KNOWN_INSTRUCTIONS}`,
        CONTEXT_TAG_CLOSE
      ].join("\n");
    case "unknown_reasoning" /* UnknownReasoning */:
      return [
        CONTEXT_TAG_OPEN,
        `${FIELD_MODEL} ${context.model}`,
        `${FIELD_INSTRUCTIONS} ${UNKNOWN_REASONING_INSTRUCTIONS}`,
        CONTEXT_TAG_CLOSE
      ].join("\n");
    case "unavailable" /* Unavailable */:
      return [
        CONTEXT_TAG_OPEN,
        `${FIELD_MODEL} ${UNAVAILABLE_MODEL_VALUE}`,
        `${FIELD_REASON} ${context.reason}`,
        `${FIELD_INSTRUCTIONS} ${UNAVAILABLE_INSTRUCTIONS}`,
        CONTEXT_TAG_CLOSE
      ].join("\n");
  }
}

// src/adapters/pi/_projection.ts
var AI_DISCLOSURE_SECTION_KEY = "ai_disclosure";
function readApiThinkingLevel(api) {
  try {
    return api.getThinkingLevel?.() ?? null;
  } catch {
    return null;
  }
}
function readPiContextSnapshot(context, api) {
  const model = context.model === void 0 ? null : context.model.id;
  const thinkingLevel = context.thinkingLevel ?? readApiThinkingLevel(api);
  return { model, thinkingLevel };
}
function projectPiModelContext(snapshot) {
  return normalizeModelContext({
    model: snapshot.model,
    reasoningLevel: snapshot.thinkingLevel,
    battleMode: false
  });
}

// src/adapters/pi/extension.ts
var aiDisclosureExtension = (api) => {
  api.on("before_agent_start" /* BeforeAgentStart */, (event, context) => {
    try {
      const modelContext = projectPiModelContext(readPiContextSnapshot(context, api));
      event.systemPromptOptions.sections[AI_DISCLOSURE_SECTION_KEY] = renderModelContextInjection(modelContext);
    } catch {
      return;
    }
  });
};
var extension_default = aiDisclosureExtension;
export {
  extension_default as default
};
