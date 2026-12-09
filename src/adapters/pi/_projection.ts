import { type ModelContext, normalizeModelContext } from "../../core/model_context.ts";

/**
 * The minimal structural view of one Pi model reference.
 *
 * Only the identifier is disclosure data; the provider prefix is deliberately not part of the projection.
 */
interface PiModelReference {
	readonly id: string;
}

/**
 * The minimal structural view of the Pi extension context this adapter reads.
 *
 * The runtime object may expose far more, including a thinking-level field that is absent when the session runtime did
 * not provide one.
 */
export interface PiExtensionContext {
	readonly model: PiModelReference | undefined;
	readonly thinkingLevel?: string | undefined;
}

/**
 * The Pi extension events this adapter registers.
 */
export enum PiHookEvent {
	BeforeAgentStart = "before_agent_start",
}

/**
 * The mutable system-prompt sections Pi exposes before an agent run starts.
 */
interface PiSystemPromptOptions {
	sections: Record<string, string>;
}

/**
 * The Pi event that fires before each agent run.
 */
export interface PiBeforeAgentStartEvent {
	readonly type: PiHookEvent.BeforeAgentStart;
	systemPromptOptions: PiSystemPromptOptions;
}

export type PiBeforeAgentStartHandler = (event: PiBeforeAgentStartEvent, context: PiExtensionContext) => void;

/**
 * The minimal structural view of the Pi API object passed to an extension factory.
 *
 * The thinking-level accessor lives on this object; the extension context has no such method in Pi 1.8.0. Older Pi
 * builds do not expose the accessor at all and a build that does may still report no level, so both the accessor and
 * its result are optional and the projection never assumes a level exists.
 */
export interface PiExtensionApi {
	on(event: PiHookEvent.BeforeAgentStart, handler: PiBeforeAgentStartHandler): void;
	getThinkingLevel?(): string | undefined;
}

/**
 * The extension factory Pi loads from the bundle's default export.
 */
export type PiExtensionFactory = (api: PiExtensionApi) => void;

/**
 * The system-prompt section key this extension owns.
 *
 * Assigning the same key replaces the previous block in place, so Pi needs no dedupe state and the transcript never
 * accumulates a second copy.
 */
export const AI_DISCLOSURE_SECTION_KEY = "ai_disclosure";

/**
 * The live values one Pi run reports.
 */
export interface PiContextSnapshot {
	readonly model: string | null;
	readonly thinkingLevel: string | null;
}

/**
 * Reads the thinking level from the Pi API accessor.
 *
 * The accessor is absent on older Pi builds and its result is not guaranteed at runtime, so a missing accessor, a
 * `undefined` result, or a throw all mean "no reasoning level was reported". Reporting `null` here keeps the model
 * usable, because a model without a reasoning level still produces a disclosure.
 */
function readApiThinkingLevel(api: PiExtensionApi): string | null {
	try {
		return api.getThinkingLevel?.() ?? null;
	} catch {
		return null;
	}
}

/**
 * Reads the live model identifier and thinking level for one run.
 *
 * The identifier is the pure model id without a provider prefix. The thinking level comes from the context when the
 * session runtime provides it, and otherwise from the Pi API accessor.
 */
export function readPiContextSnapshot(context: PiExtensionContext, api: PiExtensionApi): PiContextSnapshot {
	const model = context.model === undefined ? null : context.model.id;
	const thinkingLevel = context.thinkingLevel ?? readApiThinkingLevel(api);
	return { model, thinkingLevel };
}

/**
 * Projects a Pi snapshot into the shared normalized model context.
 *
 * No reasoning level is inferred and no model family or provider is substituted.
 */
export function projectPiModelContext(snapshot: PiContextSnapshot): ModelContext {
	return normalizeModelContext({
		model: snapshot.model,
		reasoningLevel: snapshot.thinkingLevel,
		battleMode: false,
	});
}
