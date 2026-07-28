import { err, ok } from "neverthrow";
import { z } from "zod";

import { createErrorContext, type ErrorContext, type Result } from "../result/result.ts";

export enum ProcessMode {
	Stdio = "stdio",
	Serve = "serve",
}

const ProcessModeSchema = z.nativeEnum(ProcessMode);

export enum ProcessModeFailureReason {
	Usage = "usage",
}

export type ProcessModeFailure = ErrorContext & {
	reason: ProcessModeFailureReason.Usage;
};

export function parseProcessMode(args: readonly string[]): Result<ProcessMode, ProcessModeFailure> {
	if (args.length === 0) {
		return ok(ProcessMode.Stdio);
	}
	if (args.length !== 1) {
		return err(processModeUsageFailure());
	}

	const mode = ProcessModeSchema.safeParse(args[0]);
	if (mode.success) {
		return ok(mode.data);
	}

	return err(processModeUsageFailure());
}

function processModeUsageFailure(): ProcessModeFailure {
	return {
		...createErrorContext(new Error("Process mode arguments are invalid.")),
		reason: ProcessModeFailureReason.Usage,
	};
}
