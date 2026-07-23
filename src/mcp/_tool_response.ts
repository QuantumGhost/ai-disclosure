import type { ModelContext } from "../model_context/model_context.ts";

type ToolTextContent = {
	type: "text";
	text: string;
};

type ModelContextToolResponse = {
	content: ToolTextContent[];
	structuredContent: ModelContext;
};

export function buildModelContextToolResponse(
	modelContext: ModelContext,
): ModelContextToolResponse {
	return {
		content: [
			{
				type: "text",
				text: JSON.stringify(modelContext, null, 2),
			},
		],
		structuredContent: modelContext,
	};
}
