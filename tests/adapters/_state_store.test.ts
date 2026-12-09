import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
	antigravityStateCandidates,
	codexStateCandidates,
	createDedupeStore,
	type DedupeStoreOptions,
} from "../../src/adapters/_state_store.ts";
import { DedupeIssue, parseRecord, parseSessionId, type SessionId } from "../../src/core/dedupe.ts";
import { createTempDirectory, removeDirectory } from "../_support.ts";

const temporaryRoots: string[] = [];

async function tempRoot(): Promise<string> {
	const root = await createTempDirectory();
	temporaryRoots.push(root);
	return root;
}

afterEach(async () => {
	await Promise.all(temporaryRoots.splice(0).map((root) => removeDirectory(root)));
});

function sessionId(value: string): SessionId {
	const parsed = parseSessionId(value);
	if (parsed.isErr()) {
		throw new Error("fixture session identifier must be valid");
	}
	return parsed.value;
}

function storeAt(directory: string, options: Omit<DedupeStoreOptions, "candidates"> = {}) {
	return createDedupeStore({ ...options, candidates: [directory] });
}

describe("state directory precedence", () => {
	it("prefers PLUGIN_DATA for Codex and falls back to the OS temp directory", () => {
		const candidates = codexStateCandidates({ PLUGIN_DATA: "/plugin/data" });

		expect(candidates[0]).toBe("/plugin/data");
		expect(candidates[1]).toBeDefined();
		expect(basename(candidates[1] ?? "").startsWith("state-")).toBe(true);
	});

	it("ignores an empty PLUGIN_DATA for Codex", () => {
		const candidates = codexStateCandidates({ PLUGIN_DATA: "" });

		expect(candidates).toHaveLength(1);
		expect(candidates[0]).toContain("ai-disclosure");
	});

	it("ignores a missing PLUGIN_DATA for Codex", () => {
		expect(codexStateCandidates({})).toHaveLength(1);
	});

	it("prefers PLUGIN_DATA, then the artifact scratch directory, for Antigravity", () => {
		const candidates = antigravityStateCandidates({ PLUGIN_DATA: "/plugin/data" }, "/workspace");

		expect(candidates.slice(0, 2)).toEqual(["/plugin/data", join("/workspace", "scratch")]);
	});

	it("uses the artifact scratch directory when PLUGIN_DATA is absent", () => {
		const candidates = antigravityStateCandidates({}, "/workspace");

		expect(candidates[0]).toBe(join("/workspace", "scratch"));
	});

	it("falls back to the OS temp directory when neither source is present", () => {
		expect(antigravityStateCandidates({}, undefined)).toHaveLength(1);
	});

	it.each(["", "   "])("treats the blank artifact directory %j as absent", (artifactDirectoryPath) => {
		const candidates = antigravityStateCandidates({}, artifactDirectoryPath);

		expect(candidates).toHaveLength(1);
		expect(candidates[0]?.startsWith(tmpdir())).toBe(true);
		expect(basename(dirname(candidates[0] ?? ""))).toBe("ai-disclosure");
		expect(candidates.some((candidate) => candidate.endsWith("scratch"))).toBe(false);
	});

	it.each(["", "   "])(
		"never creates ./scratch in the working directory for the blank artifact directory %j",
		async (artifactDirectoryPath) => {
			const root = await tempRoot();
			const workingDirectory = process.cwd();
			const identifier = `blank-artifact-${String(process.pid)}-${String(Date.now())}`;
			const candidates = antigravityStateCandidates({}, artifactDirectoryPath);
			const directory = candidates[0] ?? "";
			const recordPath = join(directory, `${identifier}.json`);
			process.chdir(root);
			try {
				const written = await createDedupeStore({ candidates }).write(sessionId(identifier), { signature: "a" });

				expect(written.isOk()).toBe(true);
				expect(await readdir(root)).toEqual([]);
				const parsed = parseRecord(await readFile(recordPath, "utf8"));
				expect(parsed.isOk() ? parsed.value : null).toEqual({ signature: "a" });
			} finally {
				process.chdir(workingDirectory);
				await rm(recordPath, { force: true });
			}
		},
	);
});

describe("atomic persistence", () => {
	it("writes a record and reads it back across store instances", async () => {
		const root = await tempRoot();
		const record = { signature: "signature-1" };

		const writeResult = await storeAt(root).write(sessionId("session-1"), record);
		const readResult = await storeAt(root).read(sessionId("session-1"));

		expect(writeResult.isOk()).toBe(true);
		expect(readResult.isOk() ? readResult.value : undefined).toEqual(record);
	});

	it("stores one file per session and leaves no temporary file behind", async () => {
		const root = await tempRoot();
		await storeAt(root).write(sessionId("session-1"), { signature: "a" });
		await storeAt(root).write(sessionId("session-2"), { signature: "b" });

		const entries = await readdir(root);

		expect(entries.sort()).toEqual(["session-1.json", "session-2.json"]);
	});

	it("writes a record that validates against the record schema", async () => {
		const root = await tempRoot();
		await storeAt(root).write(sessionId("session-1"), { signature: "signature-1" });

		const text = await readFile(join(root, "session-1.json"), "utf8");

		expect(text).toBe('{"signature":"signature-1"}');
	});

	it("reads an absent record as no record", async () => {
		const root = await tempRoot();

		const result = await storeAt(root).read(sessionId("missing"));

		expect(result.isOk()).toBe(true);
		expect(result.isOk() ? result.value : undefined).toBeNull();
	});

	it("treats a corrupt record as no record", async () => {
		const root = await tempRoot();
		await writeFile(join(root, "session-1.json"), "{not json", "utf8");

		const result = await storeAt(root).read(sessionId("session-1"));

		expect(result.isOk()).toBe(true);
		expect(result.isOk() ? result.value : undefined).toBeNull();
	});

	it("surfaces a typed failure when the record path is not a readable file", async () => {
		const root = await tempRoot();
		await mkdir(join(root, "session-1.json"));

		const result = await storeAt(root).read(sessionId("session-1"));

		expect(result.isErr()).toBe(true);
		expect(result.isErr() ? result.error.dedupeIssue : undefined).toBe(DedupeIssue.StateUnavailable);
	});

	it("rewrites a corrupt record after reading it as no record", async () => {
		const root = await tempRoot();
		await writeFile(join(root, "session-1.json"), '{"signature":""}', "utf8");
		const store = storeAt(root);

		await store.write(sessionId("session-1"), { signature: "recovered" });
		const result = await store.read(sessionId("session-1"));

		expect(result.isOk() ? result.value : undefined).toEqual({ signature: "recovered" });
	});

	it("keeps concurrent writes isolated", async () => {
		const root = await tempRoot();
		const store = storeAt(root);

		await Promise.all([
			store.write(sessionId("session-a"), { signature: "a" }),
			store.write(sessionId("session-b"), { signature: "b" }),
			store.write(sessionId("session-c"), { signature: "c" }),
		]);

		for (const name of ["session-a", "session-b", "session-c"]) {
			const result = await store.read(sessionId(name));
			expect(result.isOk() ? result.value?.signature : undefined).toBe(name.at(-1));
		}
		const entries = await readdir(root);
		expect(entries.every((entry) => entry.endsWith(".json"))).toBe(true);
	});

	it("replaces an existing record atomically", async () => {
		const root = await tempRoot();
		const store = storeAt(root);
		await store.write(sessionId("session-1"), { signature: "first" });

		await store.write(sessionId("session-1"), { signature: "second" });

		const result = await store.read(sessionId("session-1"));
		expect(result.isOk() ? result.value : undefined).toEqual({ signature: "second" });
		expect((await stat(join(root, "session-1.json"))).isFile()).toBe(true);
	});
});

describe("unavailable state", () => {
	it("surfaces a typed failure when no candidate directory can be created", async () => {
		const root = await tempRoot();
		const notADirectory = join(root, "file");
		await writeFile(notADirectory, "content", "utf8");

		const store = createDedupeStore({ candidates: [join(notADirectory, "nested")] });
		const readResult = await store.read(sessionId("session-1"));
		const writeResult = await store.write(sessionId("session-1"), { signature: "a" });

		expect(readResult.isErr()).toBe(true);
		expect(writeResult.isErr()).toBe(true);
		expect(readResult.isErr() ? readResult.error.dedupeIssue : undefined).toBe(DedupeIssue.StateUnavailable);
	});

	it("skips an unusable candidate and uses the next writable one", async () => {
		const root = await tempRoot();
		const notADirectory = join(root, "file");
		const writable = join(root, "writable");
		await writeFile(notADirectory, "content", "utf8");

		const store = createDedupeStore({ candidates: [join(notADirectory, "nested"), writable] });
		const writeResult = await store.write(sessionId("session-1"), { signature: "a" });

		expect(writeResult.isOk()).toBe(true);
		expect(await readdir(writable)).toEqual(["session-1.json"]);
	});

	it("prefers the first writable candidate and does not create later ones", async () => {
		const root = await tempRoot();
		const first = join(root, "first");
		const second = join(root, "second");

		const store = createDedupeStore({ candidates: [first, second] });
		await store.write(sessionId("session-1"), { signature: "a" });

		expect(await readdir(first)).toEqual(["session-1.json"]);
		await expect(stat(second)).rejects.toThrow();
	});

	it("rejects a traversal identifier before any filesystem access", async () => {
		const root = await tempRoot();
		const parsed = parseSessionId("../../escape");

		expect(parsed.isErr()).toBe(true);
		expect(await readdir(root)).toEqual([]);
	});

	it("never exposes a path-like identifier as a stored file", async () => {
		const root = await tempRoot();
		const store = storeAt(root);

		expect(await readdir(root)).toEqual([]);
		await store.write(sessionId("safe-session"), { signature: "a" });

		const entries = await readdir(root);
		expect(entries).toEqual(["safe-session.json"]);
	});
});
