export type ProcessMode = "stdio" | "serve";

export const PROCESS_MODE_USAGE = "Usage: deno run [permissions] main.ts [stdio|serve]";

export class ProcessModeUsageError extends Error {
	constructor() {
		super(PROCESS_MODE_USAGE);
		this.name = "ProcessModeUsageError";
	}
}

export function parseProcessMode(args: readonly string[]): ProcessMode {
	if (args.length === 0) {
		return "stdio";
	}
	if (args.length !== 1) {
		throw new ProcessModeUsageError();
	}

	const mode = args[0];
	if (mode === "stdio" || mode === "serve") {
		return mode;
	}

	throw new ProcessModeUsageError();
}
