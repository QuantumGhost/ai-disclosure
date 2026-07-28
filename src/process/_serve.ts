import { err, ok } from "neverthrow";

import { createDenoHostedRequestHandler, formatDenoHostedConfigFailure } from "../hosted/deno.ts";
import { createErrorContext, type ErrorContext, type Result } from "../result/result.ts";

const DEFAULT_HOST = "0.0.0.0";
const DEFAULT_PORT = 8000;

type HostedEnvironmentReader = {
	get(name: string): string | undefined;
};

export type SelfHostedListenerConfig = {
	hostname: string;
	port: number;
};

export enum ListenerConfigFailureReason {
	InvalidPort = "invalid_port",
}

export type ListenerConfigFailure = ErrorContext & {
	reason: ListenerConfigFailureReason.InvalidPort;
};

export function readSelfHostedListenerConfig(
	environment: HostedEnvironmentReader = Deno.env,
): Result<SelfHostedListenerConfig, ListenerConfigFailure> {
	const rawPort = environment.get("PORT");
	const port = rawPort === undefined ? DEFAULT_PORT : Number(rawPort);
	if (!Number.isInteger(port) || port < 0 || port > 65_535) {
		return err({
			...createErrorContext(new Error("Self-hosted listener port is invalid.")),
			reason: ListenerConfigFailureReason.InvalidPort,
		});
	}

	return ok({
		hostname: environment.get("MCP_HOST") ?? DEFAULT_HOST,
		port,
	});
}

export async function startSelfHostedDenoServer(
	listenerConfig: SelfHostedListenerConfig,
	environment: HostedEnvironmentReader = Deno.env,
): Promise<void> {
	const requestHandlerResult = createDenoHostedRequestHandler(environment);
	if (requestHandlerResult.isErr()) {
		console.error(formatDenoHostedConfigFailure(requestHandlerResult.error));
		Deno.exit(1);
	}
	const shutdownController = new AbortController();
	const removeSignalListeners = registerShutdownSignals(shutdownController);

	try {
		const server = Deno.serve({
			...listenerConfig,
			signal: shutdownController.signal,
		}, requestHandlerResult.value);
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
