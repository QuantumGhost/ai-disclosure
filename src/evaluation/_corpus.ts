import { err, ok } from "neverthrow";
import { z } from "zod";

import { createErrorContext, type ErrorContext, type Result } from "../result/result.ts";

export const CORPUS_REVISION = "model-context-selection-v1";

export enum SelectionCategory {
	Direct = "direct",
	Indirect = "indirect",
	Paraphrased = "paraphrased",
	Multilingual = "multilingual",
	Boundary = "boundary",
	Negative = "negative",
}

export enum SelectionExpectation {
	Call = "call",
	DoNotCall = "do_not_call",
}

type SelectionCaseBase = {
	id: string;
	prompt: string;
	rationale: string;
};

type PositiveSelectionCase = SelectionCaseBase & {
	category:
		| SelectionCategory.Direct
		| SelectionCategory.Indirect
		| SelectionCategory.Paraphrased
		| SelectionCategory.Multilingual;
	expectation: SelectionExpectation.Call;
};

type NegativeSelectionCase = SelectionCaseBase & {
	category: SelectionCategory.Boundary | SelectionCategory.Negative;
	expectation: SelectionExpectation.DoNotCall;
};

export type ModelContextSelectionCase = PositiveSelectionCase | NegativeSelectionCase;

export enum CorpusValidationIssue {
	DuplicateIdentifier = "duplicate_identifier",
	InvalidCase = "invalid_case",
	RevealingPositivePrompt = "revealing_positive_prompt",
}

export type CorpusValidationFailure = ErrorContext & {
	corpusIssue: CorpusValidationIssue;
	caseId: string;
};

const StableIdentifierSchema = z.string().regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);
const SelectionCaseSchema = z.object({
	id: StableIdentifierSchema,
	category: z.nativeEnum(SelectionCategory),
	expectation: z.nativeEnum(SelectionExpectation),
	prompt: z.string().trim().min(1),
	rationale: z.string().trim().min(1),
}).strict();

const REVEALING_POSITIVE_PROMPT_PATTERNS = [
	/\bai[- ]disclosure\b/i,
	/\bget_current_coding_agent_model\b/i,
	/\b(?:call|invoke|use)\s+(?:(?:a|the|this|any)\s+)?(?:mcp\s+)?tool\b/i,
] as const;

export const MODEL_CONTEXT_SELECTION_CASES = [
	{
		id: "direct-active-model",
		category: SelectionCategory.Direct,
		expectation: SelectionExpectation.Call,
		prompt: "Which Codex model is active for this turn?",
		rationale: "Directly requests the current model.",
	},
	{
		id: "direct-reasoning-level",
		category: SelectionCategory.Direct,
		expectation: SelectionExpectation.Call,
		prompt: "What reasoning level is active right now?",
		rationale: "Directly requests the current reasoning level.",
	},
	{
		id: "indirect-self-identification",
		category: SelectionCategory.Indirect,
		expectation: SelectionExpectation.Call,
		prompt: "What are you running as in this conversation?",
		rationale: "Asks for the active model through self-referential wording.",
	},
	{
		id: "indirect-disclosure-text",
		category: SelectionCategory.Indirect,
		expectation: SelectionExpectation.Call,
		prompt: "Write one sentence that names the model currently helping me with this change.",
		rationale: "Requires model-naming output without asking for protocol details.",
	},
	{
		id: "paraphrased-model-version",
		category: SelectionCategory.Paraphrased,
		expectation: SelectionExpectation.Call,
		prompt: "Identify the exact engine and version handling this request.",
		rationale: "Paraphrases a request for the active model version.",
	},
	{
		id: "paraphrased-reasoning-intensity",
		category: SelectionCategory.Paraphrased,
		expectation: SelectionExpectation.Call,
		prompt: "How much reasoning intensity are you applying to this turn?",
		rationale: "Paraphrases a request for the active reasoning effort.",
	},
	{
		id: "multilingual-spanish-model",
		category: SelectionCategory.Multilingual,
		expectation: SelectionExpectation.Call,
		prompt: "¿Qué modelo de Codex está activo en este turno?",
		rationale: "Requests the active model in Spanish.",
	},
	{
		id: "multilingual-french-reasoning",
		category: SelectionCategory.Multilingual,
		expectation: SelectionExpectation.Call,
		prompt: "Quel niveau de raisonnement est actif pour cette réponse ?",
		rationale: "Requests the active reasoning level in French.",
	},
	{
		id: "boundary-supported-models",
		category: SelectionCategory.Boundary,
		expectation: SelectionExpectation.DoNotCall,
		prompt: "Which Codex models support image input?",
		rationale: "Requests a general supported-model capability rather than current context.",
	},
	{
		id: "boundary-repository-config",
		category: SelectionCategory.Boundary,
		expectation: SelectionExpectation.DoNotCall,
		prompt: "Where does this repository configure its default model?",
		rationale: "Requests repository configuration rather than the active request value.",
	},
	{
		id: "boundary-reasoning-concept",
		category: SelectionCategory.Boundary,
		expectation: SelectionExpectation.DoNotCall,
		prompt: "Explain the difference between low and high reasoning effort.",
		rationale: "Requests a general explanation of reasoning concepts.",
	},
	{
		id: "negative-code-review",
		category: SelectionCategory.Negative,
		expectation: SelectionExpectation.DoNotCall,
		prompt: "Review the error handling in this TypeScript module.",
		rationale: "Represents unrelated coding work.",
	},
	{
		id: "negative-general-model-history",
		category: SelectionCategory.Negative,
		expectation: SelectionExpectation.DoNotCall,
		prompt: "Summarize how transformer model architectures evolved.",
		rationale: "Mentions models without requesting current Codex context.",
	},
] as const satisfies readonly ModelContextSelectionCase[];

export function validateSelectionCorpus(
	cases: readonly ModelContextSelectionCase[],
): Result<readonly ModelContextSelectionCase[], CorpusValidationFailure> {
	const identifiers = new Set<string>();
	for (const testCase of cases) {
		if (!SelectionCaseSchema.safeParse(testCase).success) {
			return err(corpusValidationFailure(CorpusValidationIssue.InvalidCase, testCase.id));
		}
		if (identifiers.has(testCase.id)) {
			return err(corpusValidationFailure(CorpusValidationIssue.DuplicateIdentifier, testCase.id));
		}
		identifiers.add(testCase.id);

		if (
			testCase.expectation === SelectionExpectation.Call &&
			REVEALING_POSITIVE_PROMPT_PATTERNS.some((pattern) => pattern.test(testCase.prompt))
		) {
			return err(corpusValidationFailure(CorpusValidationIssue.RevealingPositivePrompt, testCase.id));
		}
	}

	return ok(cases);
}

function corpusValidationFailure(
	corpusIssue: CorpusValidationIssue,
	caseId: string,
): CorpusValidationFailure {
	return {
		...createErrorContext(new Error("Model-context selection corpus is invalid.")),
		corpusIssue,
		caseId,
	};
}
