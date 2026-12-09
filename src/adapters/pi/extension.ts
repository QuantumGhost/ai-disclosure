import { renderModelContextInjection } from "../../core/injection.ts";
import {
	AI_DISCLOSURE_SECTION_KEY,
	type PiExtensionApi,
	type PiExtensionFactory,
	PiHookEvent,
	projectPiModelContext,
	readPiContextSnapshot,
} from "./_projection.ts";

/**
 * Replaces the disclosure section of Pi's system prompt before every agent run.
 *
 * Pi re-renders the system prompt per run and diffs its sections against the transcript, so assigning the section
 * replaces the previous block instead of appending a second one. No dedupe state and no state directory are used. The
 * handler fails open: a disclosure aid must never break the user's run.
 */
const aiDisclosureExtension: PiExtensionFactory = (api: PiExtensionApi) => {
	api.on(PiHookEvent.BeforeAgentStart, (event, context) => {
		try {
			const modelContext = projectPiModelContext(readPiContextSnapshot(context, api));
			event.systemPromptOptions.sections[AI_DISCLOSURE_SECTION_KEY] = renderModelContextInjection(modelContext);
		} catch {
			return;
		}
	});
};

export default aiDisclosureExtension;
