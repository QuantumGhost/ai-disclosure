import type { Result } from "neverthrow";

import { createCloudflareWorker } from "./src/hosted/cloudflare.ts";
import {
	createDenoHostedRequestHandler,
	type DenoEnvironmentReader,
	formatDenoHostedConfigFailure,
	type HostedConfigFailure,
} from "./src/hosted/deno.ts";

const cloudflareWorker = createCloudflareWorker();

export default cloudflareWorker;

export function startDenoDeployServer(
	environment: DenoEnvironmentReader = Deno.env,
): Result<Deno.HttpServer<Deno.NetAddr>, HostedConfigFailure> {
	return createDenoHostedRequestHandler(environment).map((requestHandler) => Deno.serve(requestHandler));
}

if (typeof Deno !== "undefined" && import.meta.main) {
	const serverResult = startDenoDeployServer();
	if (serverResult.isErr()) {
		console.error(formatDenoHostedConfigFailure(serverResult.error));
		Deno.exit(1);
	}
	await serverResult.value.finished;
}
