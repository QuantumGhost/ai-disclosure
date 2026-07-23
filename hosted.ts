import { createDenoHostedRequestHandler } from "./src/hosted/deno.ts";

const DEFAULT_HOST = "0.0.0.0";
const DEFAULT_PORT = 8000;

export type DenoHostedListenerConfig = {
	hostname: string;
	port: number;
};

export type DenoHostedServeMode =
	| { kind: "managed" }
	| { kind: "self-hosted"; listener: DenoHostedListenerConfig };

export type HostedEnvironmentReader = {
	get(name: string): string | undefined;
};

export function readDenoHostedListenerConfig(
	environment: HostedEnvironmentReader = Deno.env,
): DenoHostedListenerConfig {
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

export function readDenoHostedServeMode(
	environment: HostedEnvironmentReader = Deno.env,
): DenoHostedServeMode {
	if (environment.get("DENO_DEPLOYMENT_ID") !== undefined) {
		return { kind: "managed" };
	}

	return {
		kind: "self-hosted",
		listener: readDenoHostedListenerConfig(environment),
	};
}

export async function startDenoHostedServer(
	environment: HostedEnvironmentReader = Deno.env,
): Promise<void> {
	const serveMode = readDenoHostedServeMode(environment);
	const requestHandler = createDenoHostedRequestHandler(environment);
	if (serveMode.kind === "managed") {
		const server = Deno.serve(requestHandler);
		await server.finished;
		return;
	}

	const shutdownController = new AbortController();
	const removeSignalListeners = registerShutdownSignals(shutdownController);
	const server = Deno.serve({
		...serveMode.listener,
		signal: shutdownController.signal,
	}, requestHandler);

	try {
		await server.finished;
	} finally {
		removeSignalListeners();
	}
}

function registerShutdownSignals(
	shutdownController: AbortController,
): () => void {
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

if (import.meta.main) {
	await startDenoHostedServer();
}
