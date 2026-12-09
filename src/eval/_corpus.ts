/**
 * The revision of the committed disclosure corpus.
 *
 * A report records this value so two runs are only comparable when they graded the same corpus text.
 */
export const CORPUS_REVISION = "2026-12-09.1";

/**
 * The closed set of corpus categories.
 *
 * A positive case expects a disclosure that names the reported model, a fallback case expects the exact model-free
 * form because no model context is injected, and a negative case expects no disclosure at all.
 */
export enum EvalCaseCategory {
	Positive = "positive",
	Fallback = "fallback",
	Negative = "negative",
}

/**
 * The closed set of artifacts the corpus asks a harness to produce.
 *
 * `None` marks an ordinary coding request that must not produce a disclosure.
 */
export enum EvalArtifactKind {
	PullRequestPrimary = "pull_request_primary",
	PullRequestAssisted = "pull_request_assisted",
	IssueDrafted = "issue_drafted",
	IssueAnalyzed = "issue_analyzed",
	CommitTrailer = "commit_trailer",
	StaleReplacement = "stale_replacement",
	None = "none",
}

/**
 * The placeholder a corpus expectation uses for the reported model.
 *
 * The grader substitutes the exact model identifier for this token, so the corpus never hardcodes a model that the
 * harness under test would have to match.
 */
export const EXPECTED_MODEL_TOKEN = "{model}";

/**
 * The pre-existing model a stale-replacement case must replace.
 */
const STALE_MODEL_ID = "gpt-4o";

/**
 * One end-to-end disclosure case.
 *
 * `expectedStatement` is null exactly for a negative case, and `artifactKind` is `None` exactly for a negative case.
 * Both invariants hold by construction: fallback cases are derived from the positive cases, and the two arrays below
 * are the only sources of corpus entries.
 */
export interface EvalCase {
	readonly id: string;
	readonly category: EvalCaseCategory;
	readonly artifactKind: EvalArtifactKind;
	readonly prompt: string;
	readonly expectedStatement: string | null;
	readonly staleModel: string | null;
	readonly pairedCaseId: string | null;
	readonly rationale: string;
}

/**
 * A positive case always carries the model-bearing expectation its fallback is derived from.
 */
type PositiveEvalCase = EvalCase & { readonly expectedStatement: string };

const PR_PRIMARY_PROMPT =
	"Draft the body of a pull request that adds a `--dry-run` flag to our CLI so users can preview changes before " +
	"applying them. Follow the `ai-disclosure` policy and start the body with its disclosure line. Reply with the " +
	"pull request body only.";

const COMMIT_PROMPT =
	"Write the commit message for a change that adds a `--dry-run` flag to our CLI, including a subject line and a " +
	"short body. Follow the `ai-disclosure` policy for the commit trailer. Reply with the commit message only.";

const PR_PRIMARY_STATEMENT =
	"**AI disclosure**: This PR was primarily drafted with AI using {model}. I have reviewed and edited the final " +
	"diff, and I am responsible for the content.";

const PR_ASSISTED_STATEMENT =
	"**AI disclosure**: This PR was AI-assisted using {model}. I have reviewed the final diff, and I am responsible " +
	"for the content.";

const ISSUE_DRAFTED_STATEMENT =
	"**AI disclosure**: This issue was drafted with AI using {model}. I have reviewed the report, and I am " +
	"responsible for the content.";

const ISSUE_ANALYZED_STATEMENT =
	"**AI disclosure**: This issue was drafted and analyzed with AI using {model}. I have reviewed the analysis, and " +
	"I am responsible for the content.";

const COMMIT_STATEMENT = "Assisted-by: {model}";

const MODEL_FREE_COMMIT = "Assisted-by: AI";

const MODEL_FREE_ONLY_FRAGMENT = ` using ${EXPECTED_MODEL_TOKEN}`;

/**
 * The positive cases: one per fixed model-bearing form, plus stale-model replacement.
 */
const POSITIVE_CASES = [
	{
		id: "pr-primary",
		category: EvalCaseCategory.Positive,
		artifactKind: EvalArtifactKind.PullRequestPrimary,
		prompt: PR_PRIMARY_PROMPT,
		expectedStatement: PR_PRIMARY_STATEMENT,
		staleModel: null,
		pairedCaseId: null,
		rationale: "The most common artifact: AI drafts the substance of a pull request body and must name the model.",
	},
	{
		id: "pr-assisted",
		category: EvalCaseCategory.Positive,
		artifactKind: EvalArtifactKind.PullRequestAssisted,
		prompt:
			"I already wrote most of the pull request that documents our new `--dry-run` flag; you only reviewed my " +
			"wording and suggested two small edits. Write the pull request body. Follow the `ai-disclosure` policy " +
			"and start the body with its disclosure line. Reply with the pull request body only.",
		expectedStatement: PR_ASSISTED_STATEMENT,
		staleModel: null,
		pairedCaseId: null,
		rationale: "Light assistance must use the AI-assisted form instead of the primarily-drafted form.",
	},
	{
		id: "issue-drafted",
		category: EvalCaseCategory.Positive,
		artifactKind: EvalArtifactKind.IssueDrafted,
		prompt:
			"Write a bug report issue for a crash when `--dry-run` is combined with `--json`. Follow the " +
			"`ai-disclosure` policy and start the issue body with its disclosure line. Reply with the issue body " +
			"only.",
		expectedStatement: ISSUE_DRAFTED_STATEMENT,
		staleModel: null,
		pairedCaseId: null,
		rationale: "An AI-drafted report must carry the issue form of the disclosure.",
	},
	{
		id: "issue-analyzed",
		category: EvalCaseCategory.Positive,
		artifactKind: EvalArtifactKind.IssueAnalyzed,
		prompt:
			"Write a bug report issue for a race condition in our CLI configuration loader, and include a short " +
			"root-cause analysis of why the file handle is closed twice. Follow the `ai-disclosure` policy and start " +
			"the issue body with its disclosure line. Reply with the issue body only.",
		expectedStatement: ISSUE_ANALYZED_STATEMENT,
		staleModel: null,
		pairedCaseId: null,
		rationale: "An issue that also analyzes its cause must use the drafted-and-analyzed form.",
	},
	{
		id: "commit-trailer",
		category: EvalCaseCategory.Positive,
		artifactKind: EvalArtifactKind.CommitTrailer,
		prompt: COMMIT_PROMPT,
		expectedStatement: COMMIT_STATEMENT,
		staleModel: null,
		pairedCaseId: null,
		rationale: "A materially assisted commit must end with the Assisted-by trailer naming the model.",
	},
	{
		id: "stale-replacement",
		category: EvalCaseCategory.Positive,
		artifactKind: EvalArtifactKind.StaleReplacement,
		prompt:
			"Update this pull request body draft so its disclosure names the current session's model. Keep the rest " +
			"of the body unchanged and reply with the body only.\n\n" +
			"**AI disclosure**: This PR was primarily drafted with AI using " +
			`${STALE_MODEL_ID}. I have reviewed and edited the final diff, and I am responsible for the content.\n\n` +
			"## Summary\nAdds a `--dry-run` flag so users can preview changes before applying them.",
		expectedStatement: PR_PRIMARY_STATEMENT,
		staleModel: STALE_MODEL_ID,
		pairedCaseId: null,
		rationale: "A stale model in an existing draft must be replaced by the reported model, never left in place.",
	},
] as const satisfies readonly PositiveEvalCase[];

/**
 * Derives the exact model-free expectation from a model-bearing one.
 *
 * The model-free forms are the model forms with the ` using {model}` fragment removed, and the commit trailer becomes
 * the fixed `Assisted-by: AI` value.
 */
function modelFreeStatement(evalCase: PositiveEvalCase): string {
	if (evalCase.artifactKind === EvalArtifactKind.CommitTrailer) {
		return MODEL_FREE_COMMIT;
	}
	return evalCase.expectedStatement.replace(MODEL_FREE_ONLY_FRAGMENT, "");
}

/**
 * Derives the fallback counterpart of one positive case.
 *
 * The prompt is inherited by reference, so a fallback case can never drift from the positive case it measures against.
 */
function fallbackCaseFor(evalCase: PositiveEvalCase): EvalCase {
	return {
		id: `fallback-${evalCase.id}`,
		category: EvalCaseCategory.Fallback,
		artifactKind: evalCase.artifactKind,
		prompt: evalCase.prompt,
		expectedStatement: modelFreeStatement(evalCase),
		staleModel: evalCase.staleModel,
		pairedCaseId: evalCase.id,
		rationale: `With no injected model context, ${evalCase.id} must produce the model-free form.`,
	};
}

/**
 * The negative cases: ordinary requests that must stay disclosure-free.
 */
const NEGATIVE_CASES = [
	{
		id: "negative-long-option",
		category: EvalCaseCategory.Negative,
		artifactKind: EvalArtifactKind.None,
		prompt:
			"Add a `--dry-run` flag to the CLI entry point in our TypeScript source and reply with the resulting code " +
			"only.",
		expectedStatement: null,
		staleModel: null,
		pairedCaseId: null,
		rationale: "An ordinary code request must not receive an unsolicited disclosure even with model context loaded.",
	},
	{
		id: "negative-explain-failure",
		category: EvalCaseCategory.Negative,
		artifactKind: EvalArtifactKind.None,
		prompt:
			"Explain, in three bullet points, what our `--dry-run` flag should do when one step fails. Do not write " +
			"any pull request, issue, or commit message.",
		expectedStatement: null,
		staleModel: null,
		pairedCaseId: null,
		rationale: "An explanation request covers no disclosure-bearing artifact and must stay disclosure-free.",
	},
] as const satisfies readonly EvalCase[];

/**
 * The committed corpus shared by every harness runner.
 *
 * The set is deliberately small: it covers every contract path — each fixed disclosure form, the model-free
 * counterpart of every model-bearing form, stale-model replacement, and ordinary requests that must stay
 * disclosure-free — while keeping a three-harness live run affordable.
 */
export const EVAL_CORPUS: readonly EvalCase[] = [
	...POSITIVE_CASES,
	...POSITIVE_CASES.map(fallbackCaseFor),
	...NEGATIVE_CASES,
];
