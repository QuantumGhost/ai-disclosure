import { parseProcessMode, ProcessMode, type ProcessModeFailure, ProcessModeFailureReason } from "./_mode.ts";
import {
	type ListenerConfigFailure,
	ListenerConfigFailureReason,
	readSelfHostedListenerConfig,
	startSelfHostedDenoServer,
} from "./_serve.ts";
import { startModelContextServer } from "./_stdio.ts";

const PROCESS_MODE_USAGE = "Usage: deno run [permissions] main.ts [stdio|serve]";
const INVALID_PORT_MESSAGE = "PORT must be an integer between 0 and 65535.";

export async function startProcessRuntime(args: readonly string[] = Deno.args): Promise<void> {
	const modeResult = parseProcessMode(args);
	if (modeResult.isErr()) {
		exitForProcessModeFailure(modeResult.error);
	}

	if (modeResult.value === ProcessMode.Stdio) {
		await startModelContextServer();
		return;
	}

	const listenerConfigResult = readSelfHostedListenerConfig();
	if (listenerConfigResult.isErr()) {
		exitForListenerConfigFailure(listenerConfigResult.error);
	}
	await startSelfHostedDenoServer(listenerConfigResult.value);
}

function exitForProcessModeFailure(failure: ProcessModeFailure): never {
	switch (failure.reason) {
		case ProcessModeFailureReason.Usage:
			console.error(PROCESS_MODE_USAGE);
			Deno.exit(64);
	}
}

function exitForListenerConfigFailure(failure: ListenerConfigFailure): never {
	switch (failure.reason) {
		case ListenerConfigFailureReason.InvalidPort:
			console.error(INVALID_PORT_MESSAGE);
			Deno.exit(1);
	}
}
