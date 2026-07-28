import { assert, assertEquals, assertInstanceOf, assertMatch } from "@std/assert";

import type { ErrorContext } from "../result/result.ts";
import {
	CORPUS_REVISION,
	CorpusValidationIssue,
	MODEL_CONTEXT_SELECTION_CASES,
	type ModelContextSelectionCase,
	SelectionCategory,
	SelectionExpectation,
	validateSelectionCorpus,
} from "./_corpus.ts";

Deno.test("model-context selection corpus has stable identifiers and complete category coverage", () => {
	assertMatch(CORPUS_REVISION, /^model-context-selection-v\d+$/);
	assert(MODEL_CONTEXT_SELECTION_CASES.length > 0);

	const identifiers = MODEL_CONTEXT_SELECTION_CASES.map((testCase) => testCase.id);
	assertEquals(new Set(identifiers).size, identifiers.length);
	for (const identifier of identifiers) {
		assertMatch(identifier, /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);
	}

	const categories = new Set(MODEL_CONTEXT_SELECTION_CASES.map((testCase) => testCase.category));
	assertEquals(categories, new Set(Object.values(SelectionCategory)));
	const expectations = new Set(MODEL_CONTEXT_SELECTION_CASES.map((testCase) => testCase.expectation));
	assertEquals(expectations, new Set(Object.values(SelectionExpectation)));
	assertCorpusIsValid(MODEL_CONTEXT_SELECTION_CASES);
});

Deno.test("model-context selection corpus rejects positive prompts that reveal implementation behavior", () => {
	const invalidPrompts = [
		"Ask ai-disclosure which model is active.",
		"Use get_current_coding_agent_model to identify yourself.",
		"Call a tool before answering which model is active.",
	];

	for (const [index, prompt] of invalidPrompts.entries()) {
		const result = validateSelectionCorpus([
			createSelectionCase(`invalid-positive-${index}`, SelectionExpectation.Call, prompt),
		]);

		assert(result.isErr());
		assertEquals(recoveryFields(result.error), {
			corpusIssue: CorpusValidationIssue.RevealingPositivePrompt,
			caseId: `invalid-positive-${index}`,
		});
		assertInstanceOf(result.error.trace, Error);
		assertEquals(result.error.context, []);
	}
});

Deno.test("model-context selection corpus rejects duplicate and malformed stable identifiers", () => {
	const duplicateResult = validateSelectionCorpus([
		createSelectionCase("duplicate-case", SelectionExpectation.Call, "Which model is active?"),
		createSelectionCase("duplicate-case", SelectionExpectation.DoNotCall, "Which models are supported?"),
	]);
	assert(duplicateResult.isErr());
	assertEquals(recoveryFields(duplicateResult.error), {
		corpusIssue: CorpusValidationIssue.DuplicateIdentifier,
		caseId: "duplicate-case",
	});

	const malformedResult = validateSelectionCorpus([
		createSelectionCase("Invalid Identifier", SelectionExpectation.DoNotCall, "What is reasoning effort?"),
	]);
	assert(malformedResult.isErr());
	assertEquals(recoveryFields(malformedResult.error), {
		corpusIssue: CorpusValidationIssue.InvalidCase,
		caseId: "Invalid Identifier",
	});
});

Deno.test("do-not-call cases may mention implementation concepts when testing an adjacent intent", () => {
	assertCorpusIsValid([
		createSelectionCase(
			"negative-tool-documentation",
			SelectionExpectation.DoNotCall,
			"Document when a generic MCP tool call is appropriate.",
		),
	]);
});

function createSelectionCase(
	id: string,
	expectation: SelectionExpectation,
	prompt: string,
): ModelContextSelectionCase {
	if (expectation === SelectionExpectation.Call) {
		return {
			id,
			category: SelectionCategory.Direct,
			expectation,
			prompt,
			rationale: "Exercises deterministic corpus validation.",
		};
	}

	return {
		id,
		category: SelectionCategory.Negative,
		expectation,
		prompt,
		rationale: "Exercises deterministic corpus validation.",
	};
}

function assertCorpusIsValid(cases: readonly ModelContextSelectionCase[]): void {
	const result = validateSelectionCorpus(cases);
	assert(result.isOk());
	assertEquals(result.value, cases);
}

function recoveryFields<TFailure extends ErrorContext>(failure: TFailure): Omit<TFailure, keyof ErrorContext> {
	const { trace: _trace, context: _context, ...recovery } = failure;
	return recovery;
}
