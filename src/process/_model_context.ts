import {
	type ModelContext,
	type ModelContextResolver,
	ModelContextStatus,
	NO_MODEL_CONTEXT_SOURCE,
	parseCodexContext,
	parseCodexContextJson,
} from "../model_context/model_context.ts";

const CODEX_CONTEXT_ENV_NAME = "CODEX_MODEL_CONTEXT";
const CODEX_MODEL_CONTEXT_FILE_ENV_NAME = "CODEX_MODEL_CONTEXT_FILE";
const CODEX_MODEL_ENV_NAME = "CODEX_MODEL";
const CODEX_REASONING_LEVEL_ENV_NAME = "CODEX_REASONING_LEVEL";

type ModelContextProviderOptions = {
	contextFile?: string;
	env?: Record<string, string | undefined>;
};

export async function getCodingAgentModelContext(
	options: ModelContextProviderOptions = {},
): Promise<ModelContext> {
	const environment = options.env ?? Deno.env.toObject();

	if (options.contextFile !== undefined) {
		return await readContextFile(options.contextFile);
	}

	const environmentContextFile = environment[CODEX_MODEL_CONTEXT_FILE_ENV_NAME];
	if (environmentContextFile !== undefined && environmentContextFile.trim() !== "") {
		return await readContextFile(environmentContextFile.trim());
	}

	const environmentContext = environment[CODEX_CONTEXT_ENV_NAME];
	if (environmentContext !== undefined && environmentContext.trim() !== "") {
		return parseCodexContextJson(environmentContext, `env:${CODEX_CONTEXT_ENV_NAME}`);
	}

	const environmentModel = environment[CODEX_MODEL_ENV_NAME];
	if (environmentModel !== undefined && environmentModel.trim() !== "") {
		return parseCodexContext({
			model: environmentModel,
			reasoningLevel: environment[CODEX_REASONING_LEVEL_ENV_NAME],
		}, `env:${CODEX_MODEL_ENV_NAME}`);
	}

	return {
		status: ModelContextStatus.Unavailable,
		model: null,
		reasoningLevel: null,
		source: NO_MODEL_CONTEXT_SOURCE,
		reason: "No supported Codex model context source was available.",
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
