import type { DedupeStore } from "../../core/dedupe.ts";
import { renderModelContextInjection } from "../../core/injection.ts";
import { decideInjection, HookDecision } from "../_pipeline.ts";
import { EMPTY_ENVELOPE, type HookProcessOutcome, type HookProcessStreams, runHookProcess } from "../_process.ts";
import { type CodexHookEvent, parseCodexHookStdin } from "./_input.ts";

/**
 * The additional context Codex appends to the turn.
 */
interface CodexHookSpecificOutput {
	readonly hookEventName: CodexHookEvent;
	readonly additionalContext: string;
}

/**
 * The Codex injection envelope.
 */
interface CodexInjectionEnvelope {
	readonly hookSpecificOutput: CodexHookSpecificOutput;
}

/**
 * Renders the Codex envelope for one injected block.
 */
export function renderCodexInjection(event: CodexHookEvent, additionalContext: string): string {
	const envelope: CodexInjectionEnvelope = {
		hookSpecificOutput: { hookEventName: event, additionalContext },
	};
	return JSON.stringify(envelope);
}

/**
 * Runs one Codex hook invocation.
 *
 * An input-boundary failure produces the empty envelope with no diagnostic, because the payload cannot be attributed
 * to a session. A dedupe or state failure still injects the rendered block and reports only static diagnostics. The
 * envelope always echoes the event name Codex sent.
 */
export async function handleCodexHook(stdin: string, store: DedupeStore): Promise<HookProcessOutcome> {
	const parsed = parseCodexHookStdin(stdin);
	if (parsed.isErr()) {
		return { stdout: EMPTY_ENVELOPE, stderr: [] };
	}

	const input = parsed.value;
	const outcome = await decideInjection(
		{ sessionId: input.sessionId, context: input.modelContext, freshSession: input.freshSession },
		store,
	);

	if (outcome.decision === HookDecision.Skip) {
		return { stdout: EMPTY_ENVELOPE, stderr: outcome.diagnostics };
	}

	const block = renderModelContextInjection(input.modelContext);
	return { stdout: renderCodexInjection(input.event, block), stderr: outcome.diagnostics };
}

/**
 * The Codex hook process entry function.
 *
 * The terminal streams are overridable so the entry wiring can be exercised without touching the real standard
 * streams.
 */
export async function main(store: DedupeStore, streams?: HookProcessStreams): Promise<void> {
	await runHookProcess((stdin) => handleCodexHook(stdin, store), streams);
}
