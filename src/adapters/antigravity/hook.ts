import type { DedupeStore } from "../../core/dedupe.ts";
import { renderModelContextInjection } from "../../core/injection.ts";
import { decideInjection, HookDecision } from "../_pipeline.ts";
import { EMPTY_ENVELOPE, type HookProcessOutcome, type HookProcessStreams, runHookProcess } from "../_process.ts";
import { isFirstInvocationOfTurn, parseAntigravityHookStdin } from "./_input.ts";

/**
 * One system message Antigravity appends to the invocation.
 */
interface AntigravitySystemMessage {
	readonly systemMessage: string;
}

/**
 * One injection step in the Antigravity envelope.
 */
interface AntigravityInjectStep {
	readonly systemMessage: AntigravitySystemMessage;
}

/**
 * The Antigravity injection envelope.
 */
interface AntigravityInjectionEnvelope {
	readonly injectSteps: readonly AntigravityInjectStep[];
}

/**
 * Renders the Antigravity envelope for one injected block.
 */
export function renderAntigravityInjection(systemMessage: string): string {
	const envelope: AntigravityInjectionEnvelope = {
		injectSteps: [{ systemMessage: { systemMessage } }],
	};
	return JSON.stringify(envelope);
}

/**
 * Creates the dedupe store for one invocation.
 *
 * The artifact directory arrives in the payload, so the store cannot be constructed before parsing.
 */
export type AntigravityStoreFactory = (artifactDirectoryPath: string | undefined) => DedupeStore;

/**
 * Runs one Antigravity hook invocation.
 *
 * A follow-up tool round inside one turn returns the empty envelope before any dedupe state is touched. `SessionStart`
 * always injects regardless of a recorded signature. A dedupe or state failure still injects the rendered block and
 * reports only static diagnostics.
 */
export async function handleAntigravityHook(
	stdin: string,
	createStore: AntigravityStoreFactory,
): Promise<HookProcessOutcome> {
	const parsed = parseAntigravityHookStdin(stdin);
	if (parsed.isErr()) {
		return { stdout: EMPTY_ENVELOPE, stderr: [] };
	}

	const input = parsed.value;
	if (!isFirstInvocationOfTurn(input)) {
		return { stdout: EMPTY_ENVELOPE, stderr: [] };
	}

	const outcome = await decideInjection(
		{ sessionId: input.sessionId, context: input.modelContext, freshSession: input.freshSession },
		createStore(input.artifactDirectoryPath),
	);

	if (outcome.decision === HookDecision.Skip) {
		return { stdout: EMPTY_ENVELOPE, stderr: outcome.diagnostics };
	}

	const block = renderModelContextInjection(input.modelContext);
	return { stdout: renderAntigravityInjection(block), stderr: outcome.diagnostics };
}

/**
 * The Antigravity hook process entry function.
 *
 * The terminal streams are overridable so the entry wiring can be exercised without touching the real standard
 * streams.
 */
export async function main(createStore: AntigravityStoreFactory, streams?: HookProcessStreams): Promise<void> {
	await runHookProcess((stdin) => handleAntigravityHook(stdin, createStore), streams);
}
