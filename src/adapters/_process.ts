/**
 * The output one hook invocation produces before the process edge writes it.
 */
export interface HookProcessOutcome {
	/** The exact text written to stdout: the harness envelope, or the empty envelope `{}`. */
	readonly stdout: string;
	/** Static sanitized diagnostic lines written to stderr. */
	readonly stderr: readonly string[];
}

type HookProcessHandler = (stdin: string) => Promise<HookProcessOutcome>;

/**
 * The empty harness envelope every hook exits with when it injects nothing.
 */
export const EMPTY_ENVELOPE = "{}";

const PROCESS_EDGE_MESSAGE = "ai-disclosure hook: unexpected failure";

/**
 * The terminal streams one hook process writes to and reads from.
 *
 * The interface exists so the process edge can be exercised in memory by a unit test without touching the real
 * standard streams of the test runner.
 */
export interface HookProcessStreams {
	readStdin(): Promise<string>;
	writeStdout(text: string): void;
	writeStderr(text: string): void;
	setExitCode(code: number): void;
}

function readNodeStdin(): Promise<string> {
	return new Promise((resolve, reject) => {
		let text = "";
		process.stdin.setEncoding("utf8");
		process.stdin.on("data", (chunk: string) => {
			text += chunk;
		});
		process.stdin.on("end", () => {
			resolve(text);
		});
		process.stdin.on("error", reject);
	});
}

/**
 * Builds the terminal streams over the real Node.js process.
 */
export function createNodeProcessStreams(): HookProcessStreams {
	return {
		readStdin: readNodeStdin,
		writeStdout: (text) => {
			process.stdout.write(text);
		},
		writeStderr: (text) => {
			process.stderr.write(text);
		},
		setExitCode: (code) => {
			process.exitCode = code;
		},
	};
}

function reportProcessEdgeFailure(streams: HookProcessStreams, error: Error): void {
	streams.writeStderr(`${error.stack ?? `${error.name}: ${error.message}`}\n`);
}

/**
 * Runs one hook process at the terminal boundary.
 *
 * The handler projects every expected failure itself. An unknown exception is caught here: stdout stays exactly `{}`,
 * the exit status stays zero so the agent session cannot be broken, and the original `Error` message and stack go to
 * stderr for diagnosis. No stdin payload, credential, identifier, or other external input is ever written to stderr
 * by this function.
 */
export async function runHookProcess(
	handler: HookProcessHandler,
	streams: HookProcessStreams = createNodeProcessStreams(),
): Promise<void> {
	let outcome: HookProcessOutcome;
	try {
		const stdin = await streams.readStdin();
		outcome = await handler(stdin);
	} catch (error) {
		const original = error instanceof Error ? error : new Error(PROCESS_EDGE_MESSAGE);
		streams.writeStdout(EMPTY_ENVELOPE);
		reportProcessEdgeFailure(streams, original);
		streams.setExitCode(0);
		return;
	}

	streams.writeStdout(outcome.stdout);
	for (const line of outcome.stderr) {
		streams.writeStderr(`${line}\n`);
	}
	streams.setExitCode(0);
}
