import { createCloudflareWorker } from "./src/hosted/cloudflare.ts";
import { createDenoHostedRequestHandler, type DenoEnvironmentReader } from "./src/hosted/deno.ts";

const cloudflareWorker = createCloudflareWorker();

export default cloudflareWorker;

export function startDenoDeployServer(
	environment: DenoEnvironmentReader = Deno.env,
): Deno.HttpServer<Deno.NetAddr> {
	return Deno.serve(createDenoHostedRequestHandler(environment));
}

if (typeof Deno !== "undefined" && import.meta.main) {
	const server = startDenoDeployServer();
	await server.finished;
}
