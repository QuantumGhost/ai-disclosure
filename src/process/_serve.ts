import { createDenoHostedRequestHandler } from "../hosted/deno.ts";

const DEFAULT_HOST = "0.0.0.0";
const DEFAULT_PORT = 8000;

export type HostedEnvironmentReader = {
	get(name: string): string | undefined;
};

export type SelfHostedListenerConfig = {
	hostname: string;
	port: number;
};

export function readSelfHostedListenerConfig(
	environment: HostedEnvironmentReader = Deno.env,
): SelfHostedListenerConfig {
	const rawPort = environment.get("PORT");
	const port = rawPort === undefined ? DEFAULT_PORT : Number(rawPort);
	if (!Number.isInteger(port) || port < 0 || port > 65_535) {
		throw new Error("PORT must be an integer between 0 and 65535.");
	}

	return {
		hostname: environment.get("MCP_HOST") ?? DEFAULT_HOST,
		port,
	};
}

export async function startSelfHostedDenoServer(
	environment: HostedEnvironmentReader = Deno.env,
): Promise<void> {
	const listenerConfig = readSelfHostedListenerConfig(environment);
	const requestHandler = createDenoHostedRequestHandler(environment);
	const shutdownController = new AbortController();
	const removeSignalListeners = registerShutdownSignals(shutdownController);

	try {
		const server = Deno.serve({
			...listenerConfig,
			signal: shutdownController.signal,
		}, requestHandler);
		await server.finished;
	} finally {
		removeSignalListeners();
	}
}

function registerShutdownSignals(shutdownController: AbortController): () => void {
	const signals: Deno.Signal[] = ["SIGINT", "SIGTERM"];
	const onSignal = () => shutdownController.abort();
	for (const signal of signals) {
		Deno.addSignalListener(signal, onSignal);
	}
	return () => {
		for (const signal of signals) {
			Deno.removeSignalListener(signal, onSignal);
		}
	};
}
