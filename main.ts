import { startModelContextServer } from "./src/stdio.ts";
import { startSelfHostedDenoServer } from "./src/hosted/process.ts";
import { parseProcessMode, ProcessModeUsageError } from "./src/runtime/process_mode.ts";

if (import.meta.main) {
	try {
		const mode = parseProcessMode(Deno.args);
		if (mode === "stdio") {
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
