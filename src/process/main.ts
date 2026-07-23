import { parseProcessMode, ProcessMode, ProcessModeUsageError } from "./_mode.ts";
import { startSelfHostedDenoServer } from "./_serve.ts";
import { startModelContextServer } from "./_stdio.ts";

export async function startProcessRuntime(args: readonly string[] = Deno.args): Promise<void> {
	try {
		const mode = parseProcessMode(args);
		if (mode === ProcessMode.Stdio) {
			await startModelContextServer();
		} else {
			await startSelfHostedDenoServer();
		}
	} catch (error) {
		if (error instanceof ProcessModeUsageError) {
			console.error(error.message);
			Deno.exit(64);
		}
		throw error;
	}
}
