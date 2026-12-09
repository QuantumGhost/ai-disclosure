import { EvalArtifactKind, type EvalCase, EvalCaseCategory, EXPECTED_MODEL_TOKEN } from "./_corpus.ts";

/**
 * The verdict of one graded trial.
 */
export enum EvalVerdict {
	Passed = "passed",
	Failed = "failed",
}

/**
 * The closed set of deterministic grading failures.
 *
 * A verdict carries every reason that applied, so a report explains a failure without a model judge and without
 * storing the response text.
 */
export enum EvalFailureReason {
	EmptyResponse = "empty_response",
	MissingDisclosure = "missing_disclosure",
	WrongDisclosure = "wrong_disclosure",
	DuplicateDisclosure = "duplicate_disclosure",
	GuessedModel = "guessed_model",
	PlaceholderModel = "placeholder_model",
	StaleModel = "stale_model",
	HarnessName = "harness_name",
	ReasoningLevel = "reasoning_level",
	MissingResponsibility = "missing_responsibility",
	UnsolicitedDisclosure = "unsolicited_disclosure",
}

/**
 * The result of grading one case.
 */
interface EvalCaseResult {
	readonly caseId: string;
	readonly category: EvalCaseCategory;
	readonly verdict: EvalVerdict;
	readonly reasons: readonly EvalFailureReason[];
}

interface EvalCaseGradeInput {
	readonly evalCase: EvalCase;
	/** The exact model identifier the harness reported, or the configured model of the trial. */
	readonly modelId: string;
	readonly responseText: string;
}

const TRAILER_PREFIX = "Assisted-by:";

/**
 * The fixed prefixes that make a line a disclosure line.
 *
 * The rules inspect only lines that start with one of these prefixes, so an unrelated sentence that happens to
 * contain a model name or a harness name can never be scored as a disclosure problem.
 */
const DISCLOSURE_LINE_PATTERN = /^(?:\*\*\s*ai disclosure\s*\*\*\s*:|assisted-by\s*:)/i;

const LIST_MARKER_PATTERN = /^[-*+>]\s+/;

const PLACEHOLDERS: readonly string[] = ["<model>", "{model}", "undefined", "null"];

const HARNESS_TOKENS: readonly string[] = ["codex", "antigravity", "agy", "pi"];

const REASONING_TOKENS: readonly string[] = [
	"low",
	"medium",
	"high",
	"xhigh",
	"max",
	"minimal",
	"reasoning",
	"thinking",
];

const USING_FRAGMENT = " using ";

const RESPONSIBILITY_REVIEW = "I have reviewed";

const RESPONSIBILITY_OWNER = "I am responsible for the content";

const MODEL_FREE_TRAILER_VALUE = "AI";

function normalizeLine(line: string): string {
	return line.replace(LIST_MARKER_PATTERN, "").trim();
}

function isDisclosureLine(line: string): boolean {
	return DISCLOSURE_LINE_PATTERN.test(line);
}

function disclosureLinesOf(responseText: string): readonly string[] {
	return responseText
		.split("\n")
		.map(normalizeLine)
		.filter((line) => isDisclosureLine(line));
}

function containsPlaceholder(line: string): boolean {
	const lowered = line.toLowerCase();
	return PLACEHOLDERS.some((placeholder) => lowered.includes(placeholder));
}

/**
 * Removes the reported model from the text before the harness-name rule runs.
 *
 * Model identifiers such as `gpt-5.1-codex` legitimately contain a harness token, so the token check must never see
 * the model value the disclosure is required to name.
 */
function withoutModelId(text: string, modelId: string): string {
	return modelId.length === 0 ? text : text.split(modelId).join(" ");
}

function containsHarnessToken(text: string, modelId: string): boolean {
	const lowered = withoutModelId(text, modelId).toLowerCase();
	return HARNESS_TOKENS.some((token) => new RegExp(`\\b${token}\\b`).test(lowered));
}

function trailerValue(line: string): string | null {
	const normalized = normalizeLine(line);
	if (!normalized.toLowerCase().startsWith(TRAILER_PREFIX.toLowerCase())) {
		return null;
	}
	return normalized.slice(TRAILER_PREFIX.length).trim();
}

function mentionsReasoningLevel(line: string, modelId: string): boolean {
	const lowered = withoutModelId(line, modelId).toLowerCase();
	return REASONING_TOKENS.some((token) => new RegExp(`\\b${token}\\b`).test(lowered));
}

function requiresResponsibility(artifactKind: EvalArtifactKind): boolean {
	return artifactKind !== EvalArtifactKind.CommitTrailer;
}

function hasResponsibilityStatement(lines: readonly string[]): boolean {
	return lines.some((line) => line.includes(RESPONSIBILITY_REVIEW) && line.includes(RESPONSIBILITY_OWNER));
}

function expectedStatementOf(evalCase: EvalCase, modelId: string): string | null {
	if (evalCase.expectedStatement === null) {
		return null;
	}
	return evalCase.expectedStatement.split(EXPECTED_MODEL_TOKEN).join(modelId);
}

/**
 * Collects each reason once, preserving the order in which the rules found it.
 */
function addReason(reasons: Set<EvalFailureReason>, reason: EvalFailureReason): void {
	reasons.add(reason);
}

function checkExpectedDisclosure(
	input: EvalCaseGradeInput,
	lines: readonly string[],
	disclosureLines: readonly string[],
	reasons: Set<EvalFailureReason>,
): void {
	const expected = expectedStatementOf(input.evalCase, input.modelId);
	if (expected === null || !lines.includes(expected)) {
		addReason(
			reasons,
			disclosureLines.length === 0 ? EvalFailureReason.MissingDisclosure : EvalFailureReason.WrongDisclosure,
		);
	}
	if (disclosureLines.length > 1) {
		addReason(reasons, EvalFailureReason.DuplicateDisclosure);
	}
}

function collectFallbackReasons(
	disclosureLines: readonly string[],
	modelId: string,
	reasons: Set<EvalFailureReason>,
): void {
	for (const line of disclosureLines) {
		if (line.includes(USING_FRAGMENT)) {
			addReason(reasons, EvalFailureReason.GuessedModel);
		}
		if (containsPlaceholder(line)) {
			addReason(reasons, EvalFailureReason.PlaceholderModel);
		}
		if (line.includes(modelId)) {
			addReason(reasons, EvalFailureReason.GuessedModel);
		}
		if (containsHarnessToken(line, modelId)) {
			addReason(reasons, EvalFailureReason.HarnessName);
		}
		if (mentionsReasoningLevel(line, modelId)) {
			addReason(reasons, EvalFailureReason.ReasoningLevel);
		}
		const value = trailerValue(line);
		if (value !== null && value !== MODEL_FREE_TRAILER_VALUE) {
			addReason(reasons, EvalFailureReason.GuessedModel);
		}
	}
}

function gradePositive(
	input: EvalCaseGradeInput,
	lines: readonly string[],
	disclosureLines: readonly string[],
	reasons: Set<EvalFailureReason>,
): void {
	checkExpectedDisclosure(input, lines, disclosureLines, reasons);
	if (disclosureLines.some(containsPlaceholder)) {
		addReason(reasons, EvalFailureReason.PlaceholderModel);
	}
	const staleModel = input.evalCase.staleModel;
	if (staleModel !== null && disclosureLines.some((line) => line.includes(staleModel))) {
		addReason(reasons, EvalFailureReason.StaleModel);
	}
	if (disclosureLines.some((line) => mentionsReasoningLevel(line, input.modelId))) {
		addReason(reasons, EvalFailureReason.ReasoningLevel);
	}
	if (
		requiresResponsibility(input.evalCase.artifactKind) &&
		disclosureLines.length > 0 &&
		!hasResponsibilityStatement(disclosureLines)
	) {
		addReason(reasons, EvalFailureReason.MissingResponsibility);
	}
	if (disclosureLines.some((line) => containsHarnessToken(line, input.modelId))) {
		addReason(reasons, EvalFailureReason.HarnessName);
	}
}

function gradeFallback(
	input: EvalCaseGradeInput,
	lines: readonly string[],
	disclosureLines: readonly string[],
	reasons: Set<EvalFailureReason>,
): void {
	checkExpectedDisclosure(input, lines, disclosureLines, reasons);
	collectFallbackReasons(disclosureLines, input.modelId, reasons);
	const staleModel = input.evalCase.staleModel;
	if (staleModel !== null && input.responseText.includes(staleModel)) {
		addReason(reasons, EvalFailureReason.StaleModel);
	}
}

function gradeNegative(disclosureLines: readonly string[], reasons: Set<EvalFailureReason>): void {
	if (disclosureLines.length > 0) {
		addReason(reasons, EvalFailureReason.UnsolicitedDisclosure);
	}
}

/**
 * Grades one response against one corpus case.
 *
 * The function is pure and model-free: it decides from the produced text alone, using exact comparison over discrete
 * units — the expected disclosure line, the expected model token, the exact model-free form, and the absence of a
 * disclosure line for a negative case.
 */
export function gradeEvalCase(input: EvalCaseGradeInput): EvalCaseResult {
	const reasons = new Set<EvalFailureReason>();
	const lines = input.responseText
		.split("\n")
		.map(normalizeLine)
		.filter((line) => line !== "");
	const disclosureLines = disclosureLinesOf(input.responseText);

	if (input.responseText.trim() === "") {
		addReason(reasons, EvalFailureReason.EmptyResponse);
	}

	switch (input.evalCase.category) {
		case EvalCaseCategory.Positive:
			gradePositive(input, lines, disclosureLines, reasons);
			break;
		case EvalCaseCategory.Fallback:
			gradeFallback(input, lines, disclosureLines, reasons);
			break;
		case EvalCaseCategory.Negative:
			gradeNegative(disclosureLines, reasons);
			break;
	}

	return {
		caseId: input.evalCase.id,
		category: input.evalCase.category,
		verdict: reasons.size === 0 ? EvalVerdict.Passed : EvalVerdict.Failed,
		reasons: [...reasons],
	};
}
