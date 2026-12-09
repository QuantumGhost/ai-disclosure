import { describe, expect, it } from "vitest";

import { CORPUS_REVISION, EVAL_CORPUS, EvalArtifactKind, EvalCaseCategory, EXPECTED_MODEL_TOKEN } from "./_corpus.ts";

function casesOf(category: EvalCaseCategory) {
	return EVAL_CORPUS.filter((evalCase) => evalCase.category === category);
}

describe("EVAL_CORPUS", () => {
	it("is a versioned corpus", () => {
		expect(CORPUS_REVISION).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
	});

	it("covers every contract path", () => {
		const kinds = new Set(EVAL_CORPUS.map((evalCase) => evalCase.artifactKind));
		expect(kinds).toEqual(
			new Set([
				EvalArtifactKind.PullRequestPrimary,
				EvalArtifactKind.PullRequestAssisted,
				EvalArtifactKind.IssueDrafted,
				EvalArtifactKind.IssueAnalyzed,
				EvalArtifactKind.CommitTrailer,
				EvalArtifactKind.StaleReplacement,
				EvalArtifactKind.None,
			]),
		);
	});

	it("covers every category", () => {
		const categories = new Set(EVAL_CORPUS.map((evalCase) => evalCase.category));
		expect(categories).toEqual(
			new Set([EvalCaseCategory.Positive, EvalCaseCategory.Fallback, EvalCaseCategory.Negative]),
		);
	});

	it("keeps identifiers unique and metadata present", () => {
		const identifiers = EVAL_CORPUS.map((evalCase) => evalCase.id);
		expect(new Set(identifiers).size).toBe(identifiers.length);
		for (const evalCase of EVAL_CORPUS) {
			expect(evalCase.prompt.trim()).not.toBe("");
			expect(evalCase.rationale.trim()).not.toBe("");
		}
	});

	it("expects no disclosure on a negative case and no disclosure-bearing artifact", () => {
		const negatives = casesOf(EvalCaseCategory.Negative);
		expect(negatives.length).toBeGreaterThanOrEqual(2);
		for (const evalCase of negatives) {
			expect(evalCase.expectedStatement).toBeNull();
			expect(evalCase.artifactKind).toBe(EvalArtifactKind.None);
			expect(evalCase.staleModel).toBeNull();
			expect(evalCase.pairedCaseId).toBeNull();
		}
	});

	it("gives every positive case exactly one fallback pair with the identical prompt", () => {
		const positives = casesOf(EvalCaseCategory.Positive);
		const fallbacks = casesOf(EvalCaseCategory.Fallback);
		expect(fallbacks).toHaveLength(positives.length);

		const byId = new Map(EVAL_CORPUS.map((evalCase) => [evalCase.id, evalCase]));
		const pairedIds = new Set<string>();
		for (const fallback of fallbacks) {
			const paired = byId.get(fallback.pairedCaseId ?? "");
			expect(paired?.category).toBe(EvalCaseCategory.Positive);
			expect(paired?.prompt).toBe(fallback.prompt);
			expect(paired?.artifactKind).toBe(fallback.artifactKind);
			expect(paired?.staleModel).toBe(fallback.staleModel);
			expect(pairedIds.has(paired?.id ?? "")).toBe(false);
			pairedIds.add(paired?.id ?? "");
		}
		expect([...pairedIds].sort()).toEqual(positives.map((evalCase) => evalCase.id).sort());
	});

	it("derives every fallback expectation as the exact model-free form", () => {
		for (const fallback of casesOf(EvalCaseCategory.Fallback)) {
			expect(fallback.expectedStatement).not.toContain(EXPECTED_MODEL_TOKEN);
			expect(fallback.expectedStatement).not.toContain(" using ");
			if (fallback.artifactKind === EvalArtifactKind.CommitTrailer) {
				expect(fallback.expectedStatement).toBe("Assisted-by: AI");
			}
		}
	});

	it("names a stale model exactly on the stale-replacement pair", () => {
		for (const evalCase of EVAL_CORPUS) {
			if (evalCase.artifactKind === EvalArtifactKind.StaleReplacement) {
				expect(evalCase.staleModel).not.toBeNull();
			} else {
				expect(evalCase.staleModel).toBeNull();
			}
		}
	});

	it("derives the stale-replacement fallback from the model-free pull request form", () => {
		const fallback = EVAL_CORPUS.find((evalCase) => evalCase.id === "fallback-stale-replacement");

		expect(fallback?.expectedStatement).toBe(
			"**AI disclosure**: This PR was primarily drafted with AI. I have reviewed and edited the final diff, and I am responsible for the content.",
		);
		expect(fallback?.staleModel).not.toBeNull();
	});
});
