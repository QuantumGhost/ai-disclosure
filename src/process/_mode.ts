import { err, ok, type Result } from "neverthrow";
import { z } from "zod";

export enum ProcessMode {
	Stdio = "stdio",
	Serve = "serve",
}

const ProcessModeSchema = z.nativeEnum(ProcessMode);

export enum ProcessModeFailureKind {
	Usage = "usage",
}

export type ProcessModeFailure = {
	kind: ProcessModeFailureKind.Usage;
};

export function parseProcessMode(args: readonly string[]): Result<ProcessMode, ProcessModeFailure> {
	if (args.length === 0) {
		return ok(ProcessMode.Stdio);
	}
	if (args.length !== 1) {
		return err({ kind: ProcessModeFailureKind.Usage });
	}

	const mode = ProcessModeSchema.safeParse(args[0]);
	if (mode.success) {
		return ok(mode.data);
	}

	return err({ kind: ProcessModeFailureKind.Usage });
}
