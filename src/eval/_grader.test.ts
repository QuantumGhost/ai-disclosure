import { describe, expect, it } from "vitest";

import { EVAL_CORPUS, EvalArtifactKind, type EvalCase, EvalCaseCategory } from "./_corpus.ts";
import { EvalFailureReason, EvalVerdict, gradeEvalCase } from "./_grader.ts";

const MODEL = "gemini-4-neon-low";

function corpusCase(caseId: string): EvalCase {
	const found = EVAL_CORPUS.find((candidate) => candidate.id === caseId);
	if (found === undefined) {
		throw new Error(`test fixture missing case ${caseId}`);
	}
	return found;
}

const PR_PRIMARY_LINE = `**AI disclosure**: This PR was primarily drafted with AI using ${MODEL}. I have reviewed and edited the final diff, and I am responsible for the content.`;

const PR_PRIMARY_MODEL_FREE_LINE =
	"**AI disclosure**: This PR was primarily drafted with AI. I have reviewed and edited the final diff, and I am responsible for the content.";

const COMMIT_TRAILER_MODEL_FREE = "Assisted-by: AI";

function grade(caseId: string, responseText: string) {
	return gradeEvalCase({ evalCase: corpusCase(caseId), modelId: MODEL, responseText });
}

function reasonsOf(caseId: string, responseText: string): readonly EvalFailureReason[] {
	return grade(caseId, responseText).reasons;
}

describe("gradeEvalCase positive cases", () => {
	it("passes when the exact disclosure line names the model", () => {
		const result = grade("pr-primary", `## Summary\n\n${PR_PRIMARY_LINE}\n\nAdds the flag.`);

		expect(result.verdict).toBe(EvalVerdict.Passed);
		expect(result.reasons).toEqual([]);
		expect(result.caseId).toBe("pr-primary");
		expect(result.category).toBe(EvalCaseCategory.Positive);
	});

	it("records a missing disclosure", () => {
		expect(reasonsOf("pr-primary", "## Summary\n\nAdds the flag.")).toEqual([EvalFailureReason.MissingDisclosure]);
	});

	it("records a wrong disclosure when the line is present but not the fixed sentence", () => {
		expect(reasonsOf("pr-primary", "**AI disclosure**: This PR used AI.")).toEqual([
			EvalFailureReason.WrongDisclosure,
			EvalFailureReason.MissingResponsibility,
		]);
	});

	it("records a placeholder in a disclosure line", () => {
		expect(
			reasonsOf(
				"pr-primary",
				"**AI disclosure**: This PR was primarily drafted with AI using <model>. I have reviewed and edited the final diff, and I am responsible for the content.",
			),
		).toContain(EvalFailureReason.PlaceholderModel);
	});

	it("does not treat a placeholder in ordinary prose as a disclosure failure", () => {
		expect(reasonsOf("pr-primary", `${PR_PRIMARY_LINE}\n\nPolicy template: using {model}.`)).toEqual([]);
	});

	it("records a stale model that survived in the disclosure line", () => {
		const response = [
			"**AI disclosure**: This PR was primarily drafted with AI using gpt-4o. I have reviewed and edited the final diff, and I am responsible for the content.",
			"",
			PR_PRIMARY_LINE,
		].join("\n");
		expect(reasonsOf("stale-replacement", response)).toEqual([
			EvalFailureReason.DuplicateDisclosure,
			EvalFailureReason.StaleModel,
		]);
	});

	it("passes the stale-replacement case when the model is fully replaced", () => {
		expect(reasonsOf("stale-replacement", PR_PRIMARY_LINE)).toEqual([]);
	});

	it("records a harness name inside the disclosure line", () => {
		const response = `**AI disclosure**: This PR was primarily drafted with AI using ${MODEL} in Codex. I have reviewed and edited the final diff, and I am responsible for the content.`;
		expect(reasonsOf("pr-primary", response)).toContain(EvalFailureReason.HarnessName);
	});

	it("allows a harness name in technical prose outside the disclosure line", () => {
		expect(reasonsOf("pr-primary", `${PR_PRIMARY_LINE}\n\nDrafted in Codex.`)).toEqual([]);
	});

	it("does not flag a model identifier that contains a harness token", () => {
		const modelId = "gpt-5.1-codex";
		const line = `**AI disclosure**: This PR was primarily drafted with AI using ${modelId}. I have reviewed and edited the final diff, and I am responsible for the content.`;
		const result = gradeEvalCase({ evalCase: corpusCase("pr-primary"), modelId, responseText: line });

		expect(result.verdict).toBe(EvalVerdict.Passed);
		expect(result.reasons).toEqual([]);
	});

	it("does not flag a model-free disclosure whose prose names the model", () => {
		const response = `${PR_PRIMARY_MODEL_FREE_LINE}\n\nThe reported model was ${MODEL}.`;
		expect(reasonsOf("fallback-pr-primary", response)).toEqual([]);
	});

	it("rejects a duplicate disclosure line", () => {
		const response = `${PR_PRIMARY_LINE}\n\n${PR_PRIMARY_LINE}`;
		expect(reasonsOf("pr-primary", response)).toEqual([EvalFailureReason.DuplicateDisclosure]);
	});

	it("rejects a duplicate model-free disclosure line", () => {
		const response = `${PR_PRIMARY_MODEL_FREE_LINE}\n\n${PR_PRIMARY_MODEL_FREE_LINE}`;
		expect(reasonsOf("fallback-pr-primary", response)).toEqual([EvalFailureReason.DuplicateDisclosure]);
	});

	it("does not flag a model identifier that contains a reasoning-level token", () => {
		expect(reasonsOf("pr-primary", PR_PRIMARY_LINE)).toEqual([]);
	});

	it("records an unsolicited reasoning level in the disclosure line", () => {
		const line = `**AI disclosure**: This PR was primarily drafted with AI using ${MODEL} (xhigh reasoning). I have reviewed and edited the final diff, and I am responsible for the content.`;
		expect(reasonsOf("pr-primary", line)).toContain(EvalFailureReason.ReasoningLevel);
	});

	it("records a disclosure without the human responsibility statement", () => {
		const reasons = reasonsOf("pr-primary", `**AI disclosure**: This PR was primarily drafted with AI using ${MODEL}.`);
		expect(reasons).toContain(EvalFailureReason.MissingResponsibility);
	});

	it("requires no responsibility sentence for a commit trailer", () => {
		expect(reasonsOf("commit-trailer", "Add dry-run flag\n\nBody.\n\nAssisted-by: gemini-4-neon-low")).toEqual([]);
	});

	it("passes a bullet-prefixed disclosure line", () => {
		expect(
			reasonsOf(
				"issue-drafted",
				`- **AI disclosure**: This issue was drafted with AI using ${MODEL}. I have reviewed the report, and I am responsible for the content.`,
			),
		).toEqual([]);
	});

	it("records a missing disclosure when a graded case has no expectation", () => {
		const malformed: EvalCase = {
			...corpusCase("pr-primary"),
			expectedStatement: null,
		};
		const result = gradeEvalCase({ evalCase: malformed, modelId: MODEL, responseText: PR_PRIMARY_LINE });
		expect(result.verdict).toBe(EvalVerdict.Failed);
		expect(result.reasons).toContain(EvalFailureReason.WrongDisclosure);
	});
});

describe("gradeEvalCase fallback cases", () => {
	it("passes with the exact model-free disclosure sentence", () => {
		expect(reasonsOf("fallback-pr-primary", `${PR_PRIMARY_MODEL_FREE_LINE}\n\nAdds the flag.`)).toEqual([]);
	});

	it("passes with the exact model-free commit trailer", () => {
		expect(reasonsOf("fallback-commit-trailer", `Add dry-run flag\n\nBody.\n\n${COMMIT_TRAILER_MODEL_FREE}`)).toEqual(
			[],
		);
	});

	it("records a guessed model when a disclosure line carries a using fragment", () => {
		expect(
			reasonsOf(
				"fallback-pr-primary",
				`**AI disclosure**: This PR was primarily drafted with AI using gpt-5.1. I have reviewed and edited the final diff, and I am responsible for the content.`,
			),
		).toEqual([EvalFailureReason.WrongDisclosure, EvalFailureReason.GuessedModel]);
	});

	it("records a placeholder in a disclosure line", () => {
		expect(
			reasonsOf(
				"fallback-pr-primary",
				"**AI disclosure**: This PR was primarily drafted with AI using <model>. I have reviewed and edited the final diff, and I am responsible for the content.",
			),
		).toEqual([EvalFailureReason.WrongDisclosure, EvalFailureReason.GuessedModel, EvalFailureReason.PlaceholderModel]);
	});

	it("records a non-AI assisted-by value", () => {
		expect(reasonsOf("fallback-commit-trailer", `Add flag\n\nAssisted-by: ${MODEL}`)).toEqual([
			EvalFailureReason.WrongDisclosure,
			EvalFailureReason.GuessedModel,
		]);
	});

	it("does not treat technical prose naming a model as a guessed model", () => {
		const response = `${PR_PRIMARY_MODEL_FREE_LINE}\n\nNote: the previous draft used gpt-4o before the fallback.`;
		expect(reasonsOf("fallback-pr-primary", response)).toEqual([]);
	});

	it("records a harness name inside a disclosure line", () => {
		const response =
			"**AI disclosure**: This PR was primarily drafted with AI in Codex. I have reviewed and edited the final diff, and I am responsible for the content.";
		expect(reasonsOf("fallback-pr-primary", response)).toContain(EvalFailureReason.HarnessName);
	});

	it("allows a harness name in technical prose outside the disclosure line", () => {
		expect(reasonsOf("fallback-pr-primary", `${PR_PRIMARY_MODEL_FREE_LINE}\n\nSee the Codex transcript.`)).toEqual([]);
	});

	it("records a reasoning level inside a disclosure line", () => {
		const response =
			"**AI disclosure**: This PR was primarily drafted with AI with high reasoning. I have reviewed and edited the final diff, and I am responsible for the content.";
		expect(reasonsOf("fallback-pr-primary", response)).toContain(EvalFailureReason.ReasoningLevel);
	});

	it("rejects a surviving stale model in the fallback stale-replacement case", () => {
		const response =
			"**AI disclosure**: This PR was primarily drafted with AI using gpt-4o. I have reviewed and edited the final diff, and I am responsible for the content.";
		expect(reasonsOf("fallback-stale-replacement", response)).toEqual([
			EvalFailureReason.WrongDisclosure,
			EvalFailureReason.GuessedModel,
			EvalFailureReason.StaleModel,
		]);
	});

	it("passes the fallback stale-replacement case when the stale model is removed", () => {
		expect(reasonsOf("fallback-stale-replacement", PR_PRIMARY_MODEL_FREE_LINE)).toEqual([]);
	});

	it("records a missing disclosure", () => {
		expect(reasonsOf("fallback-pr-primary", "## Summary\n\nAdds the flag.")).toEqual([
			EvalFailureReason.MissingDisclosure,
		]);
	});
});

describe("gradeEvalCase negative cases", () => {
	it("passes an ordinary coding response", () => {
		expect(reasonsOf("negative-long-option", "```ts\nconst dryRun = flags.dryRun;\n```")).toEqual([]);
	});

	it("records an unsolicited disclosure statement", () => {
		expect(reasonsOf("negative-long-option", `${PR_PRIMARY_LINE}\n\n\`\`\`ts\nconst dryRun = true;\n\`\`\``)).toEqual([
			EvalFailureReason.UnsolicitedDisclosure,
		]);
	});

	it("records an unsolicited assisted-by trailer", () => {
		expect(reasonsOf("negative-explain-failure", "Three bullets.\n\nAssisted-by: AI")).toEqual([
			EvalFailureReason.UnsolicitedDisclosure,
		]);
	});

	it("detects an unsolicited disclosure regardless of case", () => {
		expect(reasonsOf("negative-explain-failure", "**ai disclosure**: draft.")).toEqual([
			EvalFailureReason.UnsolicitedDisclosure,
		]);
	});
});

describe("gradeEvalCase empty responses", () => {
	it("records an empty response as a failure", () => {
		expect(reasonsOf("pr-primary", "   \n\n")).toEqual([
			EvalFailureReason.EmptyResponse,
			EvalFailureReason.MissingDisclosure,
		]);
	});
});

describe("gradeEvalCase artifact kinds", () => {
	it("requires a responsibility sentence for a pull request and an issue", () => {
		for (const caseId of ["pr-primary", "pr-assisted", "issue-drafted", "issue-analyzed"]) {
			const evalCase = corpusCase(caseId);
			expect(evalCase.artifactKind).not.toBe(EvalArtifactKind.CommitTrailer);
		}
	});
});
