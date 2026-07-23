import type { RequestMeta } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

export type ModelContextStatus = "known" | "unknown" | "unavailable";

export const ModelContextSchema = z.object({
	status: z.enum(["known", "unknown", "unavailable"]),
	model: z.string().nullable(),
	reasoningLevel: z.string().nullable(),
	source: z.string(),
	reason: z.string().optional(),
});

export type ModelContext = z.infer<typeof ModelContextSchema>;

export type ModelContextProviderOptions = {
	contextFile?: string;
	env?: Record<string, string | undefined>;
};

export type ModelContextResolver = {
	resolve(requestContext?: ModelContext, signal?: AbortSignal): Promise<ModelContext>;
};

const CODEX_CONTEXT_ENV_NAME = "CODEX_MODEL_CONTEXT";
const CODEX_MODEL_CONTEXT_FILE_ENV_NAME = "CODEX_MODEL_CONTEXT_FILE";
const CODEX_MODEL_ENV_NAME = "CODEX_MODEL";
const CODEX_REASONING_LEVEL_ENV_NAME = "CODEX_REASONING_LEVEL";
const CODEX_TURN_METADATA_KEY = "x-codex-turn-metadata";

export const CODEX_TURN_METADATA_SOURCE = `request:${CODEX_TURN_METADATA_KEY}`;

const CodexContextSchema = z.object({
	model: z.string().trim().min(1).optional(),
	model_name: z.string().trim().min(1).optional(),
	modelName: z.string().trim().min(1).optional(),
	reasoning_level: z.string().trim().min(1).optional(),
	reasoningLevel: z.string().trim().min(1).optional(),
	reasoning_effort: z.string().trim().min(1).optional(),
	reasoningEffort: z.string().trim().min(1).optional(),
}).passthrough().transform((context) => ({
	model: context.model,
	model_name: context.model_name,
	modelName: context.modelName,
	reasoning_level: context.reasoning_level,
	reasoningLevel: context.reasoningLevel,
	reasoning_effort: context.reasoning_effort,
	reasoningEffort: context.reasoningEffort,
}));

type CodexContextInput = z.infer<typeof CodexContextSchema>;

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

export function parseCodexContext(input: unknown, source: string): ModelContext {
	const parsedContext = CodexContextSchema.safeParse(input);
	if (!parsedContext.success) {
		return unrecognizedCodexContext(source);
	}
	return modelContextFromCodexInput(parsedContext.data, source);
}

export async function getCodingAgentModelContext(
	options: ModelContextProviderOptions = {},
): Promise<ModelContext> {
	const env = options.env ?? Deno.env.toObject();

	if (options.contextFile !== undefined) {
		return await readContextFile(options.contextFile);
	}

	const envContextFile = env[CODEX_MODEL_CONTEXT_FILE_ENV_NAME];
	if (envContextFile !== undefined && envContextFile.trim() !== "") {
		return await readContextFile(envContextFile.trim());
	}

	const envContext = env[CODEX_CONTEXT_ENV_NAME];
	if (envContext !== undefined && envContext.trim() !== "") {
		return parseCodexContextJson(envContext, `env:${CODEX_CONTEXT_ENV_NAME}`);
	}

	const envModel = env[CODEX_MODEL_ENV_NAME];
	if (envModel !== undefined && envModel.trim() !== "") {
		return parseCodexContext({
			model: envModel,
			reasoningLevel: env[CODEX_REASONING_LEVEL_ENV_NAME],
		}, `env:${CODEX_MODEL_ENV_NAME}`);
	}

	return {
		status: "unavailable",
		model: null,
		reasoningLevel: null,
		source: "none",
		reason: "No supported Codex model context source was available.",
	};
}

export function parseCodexTurnMetadata(requestMetadata: RequestMeta | undefined): ModelContext | null {
	if (requestMetadata === undefined) {
		return null;
	}
	const parsedRequestMetadata = RequestMetadataSchema.safeParse(requestMetadata);
	if (!parsedRequestMetadata.success) {
		return unrecognizedCodexContext(CODEX_TURN_METADATA_SOURCE);
	}
	if (parsedRequestMetadata.data === undefined) {
		return null;
	}

	return parseCodexContext(parsedRequestMetadata.data, CODEX_TURN_METADATA_SOURCE);
}

export function createHostedModelContextResolver(): ModelContextResolver {
	return {
		resolve(requestContext?: ModelContext): Promise<ModelContext> {
			return Promise.resolve(
				requestContext ?? {
					status: "unavailable",
					model: null,
					reasoningLevel: null,
					source: "none",
					reason: "No supported Codex request metadata was available.",
				},
			);
		},
	};
}

export function createLocalModelContextResolver(
	options: ModelContextProviderOptions = {},
): ModelContextResolver {
	return {
		async resolve(requestContext?: ModelContext): Promise<ModelContext> {
			if (requestContext !== undefined) {
				return requestContext;
			}

			return await getCodingAgentModelContext(options);
		},
	};
}

async function readContextFile(contextFile: string): Promise<ModelContext> {
	const contextText = await Deno.readTextFile(contextFile);
	return parseCodexContextJson(contextText, `json-file:${contextFile}`);
}

function parseCodexContextJson(contextText: string, source: string): ModelContext {
	try {
		const parsedContext = CodexContextSchema.safeParse(JSON.parse(contextText));
		if (!parsedContext.success) {
			return unrecognizedCodexContext(source);
		}
		return modelContextFromCodexInput(parsedContext.data, source);
	} catch (error) {
		if (error instanceof SyntaxError) {
			return {
				status: "unavailable",
				model: null,
				reasoningLevel: null,
				source,
				reason: "Codex context JSON could not be parsed.",
			};
		}

		throw error;
	}
}

function modelContextFromCodexInput(contextInput: CodexContextInput, source: string): ModelContext {
	const model = firstPresentString(
		contextInput.model,
		contextInput.model_name,
		contextInput.modelName,
	);

	if (model === null) {
		return {
			status: "unavailable",
			model: null,
			reasoningLevel: null,
			source,
			reason: "Codex context did not include a recognized model field.",
		};
	}

	const reasoningLevel = readReasoningLevel(contextInput);
	if (reasoningLevel === null) {
		return {
			status: "unknown",
			model,
			reasoningLevel: null,
			source,
			reason: "Codex context did not include a reasoning level.",
		};
	}

	return {
		status: "known",
		model,
		reasoningLevel,
		source,
	};
}

function unrecognizedCodexContext(source: string): ModelContext {
	return {
		status: "unavailable",
		model: null,
		reasoningLevel: null,
		source,
		reason: "Codex context was not a recognized JSON object.",
	};
}

function readReasoningLevel(contextInput: CodexContextInput): string | null {
	return firstPresentString(
		contextInput.reasoningLevel,
		contextInput.reasoning_level,
		contextInput.reasoningEffort,
		contextInput.reasoning_effort,
	);
}

function firstPresentString(...values: Array<string | undefined>): string | null {
	for (const value of values) {
		if (value !== undefined && value.trim() !== "") {
			return value.trim();
		}
	}

	return null;
}
