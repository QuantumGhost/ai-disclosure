import { err, ok } from "neverthrow";
import { z } from "zod";

import { CURRENT_CODING_AGENT_MODEL_TOOL_NAME } from "../mcp/protocol.ts";
import { ModelContextSchema } from "../model_context/model_context.ts";
import { createErrorContext, type Result } from "../result/result.ts";
import { type EvaluationFailure, EvaluationFailureReason } from "./_failure.ts";
import { JsonObjectSchema } from "./_json.ts";

export const EVALUATION_MCP_SERVER_NAME = "model_context_evaluation";

export type SelectionObservation = {
	targetCallCount: number;
	validTargetResultCount: number;
};

const CodexEventEnvelopeSchema = z.intersection(
	JsonObjectSchema,
	z.object({ type: z.string().trim().min(1) }),
);

const CompletedItemCandidateSchema = z.object({
	type: z.literal("item.completed"),
	item: z.object({
		type: z.string().trim().min(1),
		server: z.string().optional(),
		tool: z.string().optional(),
		status: z.string().optional(),
	}).passthrough(),
}).passthrough();

const CompletedTargetCallSchema = z.object({
	type: z.literal("item.completed"),
	item: z.object({
		type: z.literal("mcp_tool_call"),
		server: z.literal(EVALUATION_MCP_SERVER_NAME),
		tool: z.literal(CURRENT_CODING_AGENT_MODEL_TOOL_NAME),
		status: z.literal("completed"),
		result: z.object({
			structured_content: ModelContextSchema,
		}).passthrough(),
	}).passthrough(),
}).passthrough();

export function parseCodexEventStream(
	output: string,
): Result<SelectionObservation, EvaluationFailure> {
	let targetCallCount = 0;
	let validTargetResultCount = 0;
	let hasCompletedTurn = false;
	const lines = output.split("\n");

	for (const [index, line] of lines.entries()) {
		if (line.trim() === "") {
			continue;
		}
		const lineNumber = index + 1;
		let event: z.infer<typeof CodexEventEnvelopeSchema>;
		try {
			const parsedEvent = CodexEventEnvelopeSchema.safeParse(JSON.parse(line));
			if (!parsedEvent.success) {
				return err(eventFailure(EvaluationFailureReason.InvalidCodexEvent, lineNumber));
			}
			event = parsedEvent.data;
		} catch (error) {
			const syntaxError = z.instanceof(SyntaxError).safeParse(error);
			if (syntaxError.success) {
				return err(eventFailure(EvaluationFailureReason.InvalidCodexEvent, lineNumber));
			}
			throw error;
		}

		if (event.type === "turn.completed") {
			hasCompletedTurn = true;
			continue;
		}
		if (event.type === "turn.failed") {
			return err(eventFailure(EvaluationFailureReason.CodexTurnFailed, lineNumber));
		}
		if (event.type !== "item.completed") {
			continue;
		}

		const candidate = CompletedItemCandidateSchema.safeParse(event);
		if (!candidate.success) {
			return err(eventFailure(EvaluationFailureReason.InvalidCodexEvent, lineNumber));
		}
		if (candidate.data.item.type !== "mcp_tool_call") {
			continue;
		}

		const isTargetServer = candidate.data.item.server === EVALUATION_MCP_SERVER_NAME;
		const isTargetTool = candidate.data.item.tool === CURRENT_CODING_AGENT_MODEL_TOOL_NAME;
		if (!isTargetServer && !isTargetTool) {
			continue;
		}
		if (!isTargetServer || !isTargetTool) {
			return err(eventFailure(EvaluationFailureReason.InvalidTargetEvent, lineNumber));
		}
		if (candidate.data.item.status === "failed") {
			return err(eventFailure(EvaluationFailureReason.TargetCallFailed, lineNumber));
		}

		const completedTargetCall = CompletedTargetCallSchema.safeParse(event);
		if (!completedTargetCall.success) {
			return err(eventFailure(EvaluationFailureReason.InvalidTargetEvent, lineNumber));
		}
		targetCallCount += 1;
		validTargetResultCount += 1;
	}

	if (!hasCompletedTurn) {
		return err({
			...createErrorContext(new Error("Codex output did not contain a completed terminal event.")),
			evaluationFailure: EvaluationFailureReason.MissingTerminalEvent,
		});
	}

	return ok({ targetCallCount, validTargetResultCount });
}

function eventFailure(
	evaluationFailure:
		| EvaluationFailureReason.CodexTurnFailed
		| EvaluationFailureReason.InvalidCodexEvent
		| EvaluationFailureReason.InvalidTargetEvent
		| EvaluationFailureReason.TargetCallFailed,
	lineNumber: number,
): EvaluationFailure {
	return {
		...createErrorContext(new Error("Codex emitted an unusable evaluation event.")),
		evaluationFailure,
		lineNumber,
	};
}
