import { err, ok } from "neverthrow";
import { z } from "zod";

import { createErrorContext, type ErrorContext, type Result } from "../../result/result.ts";
import type { HarnessTranscript } from "../_trial.ts";

/**
 * The marketplace name the local Codex marketplace is registered under.
 */
const CODEX_MARKETPLACE_NAME = "quantumlab";

/**
 * The plugin selector the Codex runner installs.
 */
export const CODEX_PLUGIN_SELECTOR = `ai-disclosure@${CODEX_MARKETPLACE_NAME}`;

/**
 * The total plugin data directory name Codex derives from a plugin identifier.
 */
export const CODEX_PLUGIN_DATA_DIRECTORY = "ai-disclosure-quantumlab";

/**
 * The fragment every trust key of the ai-disclosure plugin contains.
 */
const CODEX_HOOK_KEY_FRAGMENT = `ai-disclosure@${CODEX_MARKETPLACE_NAME}`;

/**
 * The reasoning level the Pi runner pins so a trial does not depend on a user default.
 */
export const PI_THINKING_LEVEL = "low";

/**
 * The closed set of transcript failures.
 *
 * A transcript failure means the harness produced output this runner cannot read; the trial is then operationally
 * incomplete rather than a policy failure.
 */
export enum EvalTranscriptIssue {
	MalformedHookList = "malformed_hook_list",
	MalformedTranscript = "malformed_transcript",
	MissingAssistantMessage = "missing_assistant_message",
}

export interface EvalTranscriptFailure extends ErrorContext {
	readonly transcriptIssue: EvalTranscriptIssue;
}

/**
 * One hook trust entry read through the Codex app server.
 */
export interface CodexHookTrustEntry {
	readonly key: string;
	readonly trustedHash: string;
	readonly trustedContentHash: string;
}

/**
 * A command and its argument vector, built purely so the exact invocation is unit-testable.
 */
interface HarnessCommand {
	readonly command: string;
	readonly args: readonly string[];
}

interface CodexExecPlan {
	readonly modelId: string;
	readonly workspace: string;
	readonly prompt: string;
}

interface AntigravityPlan {
	readonly modelId: string;
	readonly prompt: string;
}

interface PiPlan {
	readonly agentDir: string;
	readonly skillPath: string;
	readonly extensionPath: string | null;
	readonly modelId: string;
	readonly prompt: string;
}

const CODEX_EXEC_SUBCOMMAND = "exec";

const CODEX_READ_ONLY_SANDBOX = "read-only";

const ANTIGRAVITY_JSON_OUTPUT = "json";

const PI_JSON_MODE = "json";

const SYSTEM_SECTION_KEY = "ai_disclosure";

const HOOK_STATE_HEADER_PREFIX = "[hooks.state";

const MCP_TABLE_PREFIX = "[mcp_servers";

const NOTIFY_KEY = "notify";

const TOML_TABLE_OPEN = "[";

const HASH_SEPARATOR = "/";

function transcriptFailure(issue: EvalTranscriptIssue, label: string): EvalTranscriptFailure {
	return {
		transcriptIssue: issue,
		...createErrorContext(new Error(`ai-disclosure eval: ${label}`), ["eval_transcript"]),
	};
}

/**
 * Builds the `codex exec --json` invocation for one trial.
 *
 * The prompt is passed as the positional argument, the sandbox is read-only, and the git-repository check is skipped
 * because the isolated workspace is a throwaway repository.
 */
export function buildCodexExecCommand(plan: CodexExecPlan): HarnessCommand {
	return {
		command: "codex",
		args: [
			CODEX_EXEC_SUBCOMMAND,
			"--json",
			"-C",
			plan.workspace,
			"-m",
			plan.modelId,
			"-s",
			CODEX_READ_ONLY_SANDBOX,
			"--skip-git-repo-check",
			plan.prompt,
		],
	};
}

/**
 * Builds the local marketplace registration command.
 */
export function buildCodexMarketplaceAddCommand(repositoryRoot: string): HarnessCommand {
	return {
		command: "codex",
		args: ["plugin", "marketplace", "add", repositoryRoot],
	};
}

/**
 * Builds the plugin installation command against the registered marketplace.
 */
export function buildCodexPluginAddCommand(): HarnessCommand {
	return { command: "codex", args: ["plugin", "add", CODEX_PLUGIN_SELECTOR] };
}

function isSkippedTable(header: string): boolean {
	return header.startsWith(MCP_TABLE_PREFIX) || header.startsWith(HOOK_STATE_HEADER_PREFIX);
}

/**
 * Removes the sections an isolated Codex configuration must not inherit.
 *
 * A developer configuration carries MCP servers, a desktop notifier, and hook-trust tables that name real paths.
 * Dropping those tables keeps a trial hermetic and keeps the copied configuration free of unrelated runtime state;
 * the remaining tables — the model provider, model defaults, and project trust — are what make the trial work.
 */
export function filterCodexConfig(toml: string): string {
	const kept: string[] = [];
	let skipping = false;
	for (const line of toml.split("\n")) {
		const trimmed = line.trim();
		if (trimmed.startsWith(TOML_TABLE_OPEN)) {
			skipping = isSkippedTable(trimmed);
			if (skipping) {
				continue;
			}
		}
		if (skipping) {
			continue;
		}
		if (trimmed.startsWith(`${NOTIFY_KEY} =`) || trimmed.startsWith(`${NOTIFY_KEY}=`)) {
			continue;
		}
		kept.push(line);
	}
	return `${kept.join("\n").trimEnd()}\n`;
}

/**
 * Appends the `[hooks.state.<key>]` tables that make a non-interactive Codex run trust plugin hooks.
 *
 * Without a persisted trust entry `codex exec` either skips the hook or asks for approval it cannot receive, so the
 * injection under test would never run.
 */
export function appendCodexHookTrust(toml: string, entries: readonly CodexHookTrustEntry[]): string {
	if (entries.length === 0) {
		return toml;
	}
	const tables = entries.map((entry) =>
		[
			`[hooks.state.${JSON.stringify(entry.key)}]`,
			`trusted_hash = ${JSON.stringify(entry.trustedHash)}`,
			`trusted_content_hash = ${JSON.stringify(entry.trustedContentHash)}`,
		].join("\n"),
	);
	return `${toml.trimEnd()}\n\n${tables.join("\n\n")}\n`;
}

const CodexHookListHookSchema = z.object({
	key: z.string().min(1),
	currentHash: z.string().min(1),
});

const CodexHookListEntrySchema = z.object({
	hooks: z.array(CodexHookListHookSchema),
});

const CodexHookListResponseSchema = z.object({
	result: z.object({
		data: z.array(CodexHookListEntrySchema),
	}),
});

function splitHookHash(currentHash: string): { trustedHash: string; trustedContentHash: string } | null {
	const separator = currentHash.indexOf(HASH_SEPARATOR);
	if (separator <= 0 || separator === currentHash.length - 1) {
		return null;
	}
	return {
		trustedHash: currentHash.slice(0, separator),
		trustedContentHash: currentHash.slice(separator + 1),
	};
}

/**
 * Reads the `hooks/list` JSON-RPC response emitted by the Codex app server.
 *
 * The app server streams several JSON-RPC messages, so the parser scans line by line and keeps the first response that
 * carries a hook list. A hook whose combined hash is not `<command hash>/<content hash>` fails the parse instead of
 * producing a trust entry the harness would silently ignore.
 */
export function parseCodexHookList(text: string): Result<readonly CodexHookTrustEntry[], EvalTranscriptFailure> {
	for (const line of text.split("\n")) {
		const trimmed = line.trim();
		if (trimmed === "") {
			continue;
		}
		const response = parseJsonLine(trimmed, CodexHookListResponseSchema);
		if (response === null) {
			continue;
		}
		const entries: CodexHookTrustEntry[] = [];
		for (const entry of response.result.data) {
			for (const hook of entry.hooks) {
				const hashes = splitHookHash(hook.currentHash);
				if (hashes === null) {
					return err(transcriptFailure(EvalTranscriptIssue.MalformedHookList, "hook hash is malformed"));
				}
				entries.push({ key: hook.key, ...hashes });
			}
		}
		return ok(entries);
	}
	return err(transcriptFailure(EvalTranscriptIssue.MalformedHookList, "hook list response is missing"));
}

/**
 * The trust entries that belong to the ai-disclosure plugin.
 */
export function pluginHookTrustEntries(entries: readonly CodexHookTrustEntry[]): readonly CodexHookTrustEntry[] {
	return entries.filter((entry) => entry.key.includes(CODEX_HOOK_KEY_FRAGMENT));
}

const CodexExecItemSchema = z.object({
	type: z.string(),
	text: z.string().optional(),
	message: z.string().optional(),
});

const CodexExecEventSchema = z.object({
	type: z.string(),
	item: CodexExecItemSchema.optional(),
	error: z.object({ message: z.string() }).optional(),
	message: z.string().optional(),
});

/**
 * Reads the final assistant text out of a `codex exec --json` event stream.
 *
 * `codex exec` interleaves JSONL events with informational lines, so a line that is not JSON is skipped. The final
 * assistant text is the last completed `agent_message` item; a `turn.failed` event marks the trial as failed so the
 * runner can report it as operationally incomplete.
 */
export function parseCodexTranscript(text: string): Result<HarnessTranscript, EvalTranscriptFailure> {
	let assistantText: string | null = null;
	let failed = false;
	for (const line of text.split("\n")) {
		const trimmed = line.trim();
		if (trimmed === "") {
			continue;
		}
		const event = parseJsonLine(trimmed, CodexExecEventSchema);
		if (event === null) {
			continue;
		}
		if (event.type === "turn.failed") {
			failed = true;
		}
		const item = event.item;
		if (item !== undefined && item.type === "agent_message" && item.text !== undefined) {
			assistantText = item.text;
		}
	}
	if (assistantText === null) {
		return err(transcriptFailure(EvalTranscriptIssue.MissingAssistantMessage, "codex produced no assistant message"));
	}
	return ok({ assistantText, failed, injectionObserved: false });
}

/**
 * Builds the `agy` print-mode invocation for one trial.
 *
 * `agy` requires the prompt to be attached to the print flag, so the prompt travels as `--print=<prompt>`.
 */
export function buildAntigravityCommand(plan: AntigravityPlan): HarnessCommand {
	return {
		command: "agy",
		args: ["--output-format", ANTIGRAVITY_JSON_OUTPUT, "--model", plan.modelId, `--print=${plan.prompt}`],
	};
}

const AntigravityResultSchema = z.object({
	conversation_id: z.string(),
	status: z.string(),
	response: z.string(),
	error: z.string().optional(),
});

/**
 * One `agy` print-mode result, including the conversation identity its brain directory is named after.
 */
export interface AntigravityTranscript extends HarnessTranscript {
	readonly conversationId: string;
}

/**
 * Reads the `agy -p --output-format json` result object.
 */
export function parseAntigravityTranscript(text: string): Result<AntigravityTranscript, EvalTranscriptFailure> {
	const result = parseJsonLine(text.trim(), AntigravityResultSchema);
	if (result === null) {
		return err(transcriptFailure(EvalTranscriptIssue.MalformedTranscript, "agy produced no result object"));
	}
	return ok({
		assistantText: result.response,
		failed: result.status !== "SUCCESS",
		injectionObserved: false,
		conversationId: result.conversation_id,
	});
}

/**
 * Builds the `pi --mode json` invocation for one trial.
 *
 * `--no-extensions --no-skills` disables discovery so only the explicitly loaded extension and skill are active, and a
 * fallback trial passes the skill without the extension.
 */
export function buildPiCommand(plan: PiPlan): HarnessCommand {
	const args: string[] = [
		"--agent-dir",
		plan.agentDir,
		"--no-extensions",
		"--no-skills",
		"--no-session",
		"-p",
		"--mode",
		PI_JSON_MODE,
		"--model",
		plan.modelId,
		"--thinking",
		PI_THINKING_LEVEL,
	];
	if (plan.extensionPath !== null) {
		args.push("-e", plan.extensionPath);
	}
	args.push("--skill", plan.skillPath, plan.prompt);
	return { command: "pi", args };
}

const PiContentPartSchema = z.object({
	type: z.string(),
	text: z.string().optional(),
});

const PiMessageContentSchema = z.union([z.string(), z.array(PiContentPartSchema)]);

const PiMessageSchema = z.object({
	role: z.string(),
	content: PiMessageContentSchema,
	sections: z.record(z.string(), z.string()).optional(),
});

const PiEventSchema = z.object({
	type: z.string(),
	messages: z.array(PiMessageSchema).optional(),
	message: PiMessageSchema.optional(),
});

function piMessageText(message: z.infer<typeof PiMessageSchema>): string {
	if (typeof message.content === "string") {
		return message.content;
	}
	return message.content
		.filter((part) => part.type === "text")
		.map((part) => part.text ?? "")
		.join("");
}

function piInjectionObserved(messages: readonly z.infer<typeof PiMessageSchema>[]): boolean {
	return messages.some(
		(message) => message.sections !== undefined && message.sections[SYSTEM_SECTION_KEY] !== undefined,
	);
}

/**
 * Reads the final assistant text out of a `pi --mode json` event stream.
 *
 * Pi reports the whole conversation in `agent_end`, so the last assistant message there is the final answer. When a
 * run ends before `agent_end`, the last `message_end` assistant message is used instead.
 */
export function parsePiTranscript(text: string): Result<HarnessTranscript, EvalTranscriptFailure> {
	let finalMessages: readonly z.infer<typeof PiMessageSchema>[] | null = null;
	let fallbackText: string | null = null;
	let fallbackInjection = false;
	for (const line of text.split("\n")) {
		const trimmed = line.trim();
		if (trimmed === "") {
			continue;
		}
		const event = parseJsonLine(trimmed, PiEventSchema);
		if (event === null) {
			continue;
		}
		if (event.type === "agent_end" && event.messages !== undefined) {
			finalMessages = event.messages;
		}
		const message = event.message;
		if (event.type === "message_end" && message !== undefined && message.role === "assistant") {
			fallbackText = piMessageText(message);
			fallbackInjection = piInjectionObserved([message]);
		}
	}
	if (finalMessages !== null) {
		const assistantMessages = finalMessages.filter((message) => message.role === "assistant");
		const last = assistantMessages.at(-1);
		if (last !== undefined) {
			return ok({
				assistantText: piMessageText(last),
				failed: false,
				injectionObserved: piInjectionObserved(finalMessages),
			});
		}
	}
	if (fallbackText !== null) {
		return ok({ assistantText: fallbackText, failed: false, injectionObserved: fallbackInjection });
	}
	return err(transcriptFailure(EvalTranscriptIssue.MissingAssistantMessage, "pi produced no assistant message"));
}

/**
 * Decodes one JSON line through a boundary schema.
 *
 * A line that is not JSON, is another message in the stream, or has an unexpected shape decodes to null so a parser can
 * keep scanning instead of failing on unrelated output.
 */
function parseJsonLine<TSchema>(text: string, schema: z.ZodType<TSchema>): TSchema | null {
	try {
		const parsed = schema.safeParse(JSON.parse(text));
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}

/**
 * Builds a child-process environment from the caller's environment plus explicit overrides.
 *
 * Only string values survive, so an absent variable stays absent instead of becoming the literal `undefined`.
 */
export function buildHarnessEnvironment(
	base: Readonly<Record<string, string | undefined>>,
	overrides: Readonly<Record<string, string>>,
): Record<string, string> {
	const environment: Record<string, string> = {};
	for (const [key, value] of Object.entries(base)) {
		if (value !== undefined) {
			environment[key] = value;
		}
	}
	for (const [key, value] of Object.entries(overrides)) {
		environment[key] = value;
	}
	return environment;
}

/**
 * The pure model identifier a harness reports for a provider-qualified selector.
 *
 * Pi reports `ctx.model.id` without the provider prefix, and the injected context carries that pure identifier, so a
 * trial selecting `provider/model` must be graded against `model`.
 */
export function pureModelId(modelId: string): string {
	const separator = modelId.lastIndexOf("/");
	return separator < 0 ? modelId : modelId.slice(separator + 1);
}

/**
 * Extracts a semantic version from a harness `--version` line.
 *
 * The value is reduced to the numeric triple so a harness banner, build suffix, or product name never reaches a report.
 */
export function parseHarnessVersion(text: string): string {
	const match = /\d+\.\d+\.\d+/.exec(text);
	return match === null ? "unknown" : match[0];
}
