import { z } from "zod";

export enum ProcessMode {
	Stdio = "stdio",
	Serve = "serve",
}

const ProcessModeSchema = z.nativeEnum(ProcessMode);
const PROCESS_MODE_USAGE = "Usage: deno run [permissions] main.ts [stdio|serve]";

export class ProcessModeUsageError extends Error {
	constructor() {
		super(PROCESS_MODE_USAGE);
		this.name = "ProcessModeUsageError";
	}
}

export function parseProcessMode(args: readonly string[]): ProcessMode {
	if (args.length === 0) {
		return ProcessMode.Stdio;
	}
	if (args.length !== 1) {
		throw new ProcessModeUsageError();
	}

	const mode = ProcessModeSchema.safeParse(args[0]);
	if (mode.success) {
		return mode.data;
	}

	throw new ProcessModeUsageError();
}
