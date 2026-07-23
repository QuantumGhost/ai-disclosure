import type { RequestMeta } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { type ModelContext, parseCodexContext } from "../model_context/model_context.ts";
import { CODEX_TURN_METADATA_KEY, CODEX_TURN_METADATA_SOURCE } from "./protocol.ts";

const CodexTurnMetadataSchema = z.object({
	model: z.string().trim().min(1).optional(),
	reasoning_effort: z.string().trim().min(1).optional(),
}).passthrough().transform(({ model, reasoning_effort }) => ({
	model,
	reasoning_effort,
}));

const RequestMetadataSchema = z.object({
	[CODEX_TURN_METADATA_KEY]: CodexTurnMetadataSchema.optional(),
}).passthrough().transform((metadata) => metadata[CODEX_TURN_METADATA_KEY]);

export function parseCodexTurnMetadata(requestMetadata: RequestMeta | undefined): ModelContext | null {
	if (requestMetadata === undefined) {
		return null;
	}
	const parsedRequestMetadata = RequestMetadataSchema.safeParse(requestMetadata);
	if (!parsedRequestMetadata.success) {
		return parseCodexContext(null, CODEX_TURN_METADATA_SOURCE);
	}
	if (parsedRequestMetadata.data === undefined) {
		return null;
	}

	return parseCodexContext(parsedRequestMetadata.data, CODEX_TURN_METADATA_SOURCE);
}
