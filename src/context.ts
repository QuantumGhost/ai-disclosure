import { z } from "zod";

export type ModelContextStatus = "known" | "unknown" | "unavailable";

export type ModelContext = {
	status: ModelContextStatus;
	model: string | null;
	reasoningLevel: string | null;
	source: string;
	reason?: string;
};

export type ModelContextProviderOptions = {
	contextFile?: string;
	env?: Record<string, string | undefined>;
};

const CODEX_CONTEXT_ENV_NAME = "CODEX_MODEL_CONTEXT";
const CODEX_MODEL_CONTEXT_FILE_ENV_NAME = "CODEX_MODEL_CONTEXT_FILE";
const CODEX_MODEL_ENV_NAME = "CODEX_MODEL";
const CODEX_REASONING_LEVEL_ENV_NAME = "CODEX_REASONING_LEVEL";

const CodexContextSchema = z.object({
	model: z.string().trim().min(1).optional(),
	model_name: z.string().trim().min(1).optional(),
	modelName: z.string().trim().min(1).optional(),
	reasoning_level: z.string().trim().min(1).optional(),
	reasoningLevel: z.string().trim().min(1).optional(),
	reasoning_effort: z.string().trim().min(1).optional(),
	reasoningEffort: z.string().trim().min(1).optional(),
}).passthrough();

type CodexContextInput = z.infer<typeof CodexContextSchema>;

export function parseCodexContext(input: unknown, source: string): ModelContext {
	const parsedContext = CodexContextSchema.safeParse(input);
	if (!parsedContext.success) {
		return {
			status: "unavailable",
			model: null,
			reasoningLevel: null,
			source,
			reason: "Codex context was not a recognized JSON object.",
		};
	}

	const model = firstPresentString(
		parsedContext.data.model,
		parsedContext.data.model_name,
		parsedContext.data.modelName,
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

	const reasoningLevel = readReasoningLevel(parsedContext.data);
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

async function readContextFile(contextFile: string): Promise<ModelContext> {
	const contextText = await Deno.readTextFile(contextFile);
	return parseCodexContextJson(contextText, `json-file:${contextFile}`);
}

function parseCodexContextJson(contextText: string, source: string): ModelContext {
	try {
		return parseCodexContext(JSON.parse(contextText), source);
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
