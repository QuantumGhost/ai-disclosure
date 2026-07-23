import { z } from "zod";

export enum ModelContextStatus {
	Known = "known",
	UnknownReasoning = "unknown",
	Unavailable = "unavailable",
}

export const NO_MODEL_CONTEXT_SOURCE = "none";

const ModelContextStatusSchema = z.nativeEnum(ModelContextStatus);
const ModelContextValueSchema = z.string().trim().min(1);
const ModelContextSourceSchema = z.string().trim().min(1);
const ModelContextReasonSchema = z.string().trim().min(1);

const KnownModelContextSchema = z.object({
	status: z.literal(ModelContextStatus.Known),
	model: ModelContextValueSchema,
	reasoningLevel: ModelContextValueSchema,
	source: ModelContextSourceSchema,
}).strict();

const UnknownReasoningModelContextSchema = z.object({
	status: z.literal(ModelContextStatus.UnknownReasoning),
	model: ModelContextValueSchema,
	reasoningLevel: z.null(),
	source: ModelContextSourceSchema,
	reason: ModelContextReasonSchema,
}).strict();

const UnavailableModelContextSchema = z.object({
	status: z.literal(ModelContextStatus.Unavailable),
	model: z.null(),
	reasoningLevel: z.null(),
	source: ModelContextSourceSchema,
	reason: ModelContextReasonSchema,
}).strict();

const ModelContextVariantSchema = z.discriminatedUnion("status", [
	KnownModelContextSchema,
	UnknownReasoningModelContextSchema,
	UnavailableModelContextSchema,
]);

export type ModelContext = z.infer<typeof ModelContextVariantSchema>;

export const ModelContextSchema = z.intersection(
	z.object({ status: ModelContextStatusSchema }).passthrough(),
	ModelContextVariantSchema,
);

export type ModelContextResolver = {
	resolve(requestContext?: ModelContext, signal?: AbortSignal): Promise<ModelContext>;
};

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

export function parseCodexContext(input: unknown, source: string): ModelContext {
	const parsedContext = CodexContextSchema.safeParse(input);
	if (!parsedContext.success) {
		return unrecognizedCodexContext(source);
	}
	return modelContextFromCodexInput(parsedContext.data, source);
}

export function createHostedModelContextResolver(): ModelContextResolver {
	return {
		resolve(requestContext?: ModelContext): Promise<ModelContext> {
			return Promise.resolve(
				requestContext ?? {
					status: ModelContextStatus.Unavailable,
					model: null,
					reasoningLevel: null,
					source: NO_MODEL_CONTEXT_SOURCE,
					reason: "No supported Codex request metadata was available.",
				},
			);
		},
	};
}

export function parseCodexContextJson(contextText: string, source: string): ModelContext {
	try {
		const parsedContext = CodexContextSchema.safeParse(JSON.parse(contextText));
		if (!parsedContext.success) {
			return unrecognizedCodexContext(source);
		}
		return modelContextFromCodexInput(parsedContext.data, source);
	} catch (error) {
		if (error instanceof SyntaxError) {
			return {
				status: ModelContextStatus.Unavailable,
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
			status: ModelContextStatus.Unavailable,
			model: null,
			reasoningLevel: null,
			source,
			reason: "Codex context did not include a recognized model field.",
		};
	}

	const reasoningLevel = readReasoningLevel(contextInput);
	if (reasoningLevel === null) {
		return {
			status: ModelContextStatus.UnknownReasoning,
			model,
			reasoningLevel: null,
			source,
			reason: "Codex context did not include a reasoning level.",
		};
	}

	return {
		status: ModelContextStatus.Known,
		model,
		reasoningLevel,
		source,
	};
}

function unrecognizedCodexContext(source: string): ModelContext {
	return {
		status: ModelContextStatus.Unavailable,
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
