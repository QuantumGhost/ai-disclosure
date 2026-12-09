import { describe, expect, it } from "vitest";

import {
	createNodeProcessStreams,
	EMPTY_ENVELOPE,
	type HookProcessOutcome,
	type HookProcessStreams,
	runHookProcess,
} from "./_process.ts";

interface RecordedStreams {
	readonly streams: HookProcessStreams;
	readonly stdout: string[];
	readonly stderr: string[];
	readonly exitCodes: number[];
}

function createStreams(stdin: string): RecordedStreams {
	const stdout: string[] = [];
	const stderr: string[] = [];
	const exitCodes: number[] = [];
	return {
		stdout,
		stderr,
		exitCodes,
		streams: {
			readStdin: () => Promise.resolve(stdin),
			writeStdout: (text) => {
				stdout.push(text);
			},
			writeStderr: (text) => {
				stderr.push(text);
			},
			setExitCode: (code) => {
				exitCodes.push(code);
			},
		},
	};
}

const INJECTED_OUTCOME: HookProcessOutcome = {
	stdout: '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"block"}}',
	stderr: ["ai-disclosure hook: dedupe state could not be read; the injected context was not persisted"],
};

describe("runHookProcess", () => {
	it("passes stdin to the handler and writes its outcome", async () => {
		const recorded = createStreams("payload");

		await runHookProcess((stdin) => Promise.resolve({ stdout: stdin.toUpperCase(), stderr: [] }), recorded.streams);

		expect(recorded.stdout).toEqual(["PAYLOAD"]);
		expect(recorded.stderr).toEqual([]);
		expect(recorded.exitCodes).toEqual([0]);
	});

	it("writes one line per diagnostic to stderr", async () => {
		const recorded = createStreams("payload");

		await runHookProcess(() => Promise.resolve(INJECTED_OUTCOME), recorded.streams);

		expect(recorded.stdout).toEqual([INJECTED_OUTCOME.stdout]);
		expect(recorded.stderr).toEqual([`${INJECTED_OUTCOME.stderr[0]}\n`]);
	});

	it("writes the empty envelope and exits zero on an unknown Error", async () => {
		const recorded = createStreams("payload");

		await runHookProcess(() => Promise.reject(new Error("unexpected defect")), recorded.streams);

		expect(recorded.stdout).toEqual([EMPTY_ENVELOPE]);
		expect(recorded.exitCodes).toEqual([0]);
	});

	it("reports the original error stack on stderr without the stdin payload", async () => {
		const recorded = createStreams("sensitive-payload");

		await runHookProcess(() => Promise.reject(new Error("unexpected defect")), recorded.streams);

		const diagnostic = recorded.stderr.join("");
		expect(diagnostic).toContain("unexpected defect");
		expect(diagnostic).toContain("Error");
		expect(diagnostic).not.toContain("sensitive-payload");
	});

	it("reports a throw before the handler resolves", async () => {
		const recorded = createStreams("payload");

		await runHookProcess(() => {
			throw new Error("synchronous defect");
		}, recorded.streams);

		expect(recorded.stdout).toEqual([EMPTY_ENVELOPE]);
		expect(recorded.stderr.join("")).toContain("synchronous defect");
	});

	it("normalizes a non-Error rejection to the static edge message", async () => {
		const recorded = createStreams("payload");

		await runHookProcess(() => Promise.reject("not an error"), recorded.streams);

		expect(recorded.stdout).toEqual([EMPTY_ENVELOPE]);
		expect(recorded.stderr.join("")).toContain("ai-disclosure hook: unexpected failure");
		expect(recorded.exitCodes).toEqual([0]);
	});

	it("reports a stdin read failure through the same boundary", async () => {
		const recorded = createStreams("payload");
		const failing: HookProcessStreams = {
			...recorded.streams,
			readStdin: () => Promise.reject(new Error("stdin failed")),
		};

		await runHookProcess(() => Promise.resolve(INJECTED_OUTCOME), failing);

		expect(recorded.stdout).toEqual([EMPTY_ENVELOPE]);
		expect(recorded.stderr.join("")).toContain("stdin failed");
	});
});

describe("createNodeProcessStreams", () => {
	it("binds the real process streams without touching them", () => {
		const streams = createNodeProcessStreams();

		expect(Object.keys(streams).sort()).toEqual(["readStdin", "setExitCode", "writeStderr", "writeStdout"]);
		expect(typeof streams.readStdin).toBe("function");
	});
});

describe("EMPTY_ENVELOPE", () => {
	it("is the empty JSON object", () => {
		expect(EMPTY_ENVELOPE).toBe("{}");
	});
});
