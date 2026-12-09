import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { err, ok, ResultAsync } from "neverthrow";

import {
	createStateUnavailableFailure,
	type DedupeFailure,
	type DedupeRecord,
	type DedupeStore,
	encodeRecord,
	parseRecord,
	type SessionId,
} from "../core/dedupe.ts";
import type { Result } from "../result/result.ts";

const STATE_ROOT_DIRECTORY = "ai-disclosure";

const SCRATCH_DIRECTORY = "scratch";

const RECORD_FILE_EXTENSION = ".json";

const DEFAULT_USER_IDENTIFIER = "default";

/**
 * The environment values the adapter tree is allowed to read for state resolution.
 */
interface ProcessEnvironment {
	readonly PLUGIN_DATA?: string | undefined;
}

function processUserIdentifier(): string {
	const getuid = process.getuid;
	return typeof getuid === "function" ? String(getuid()) : DEFAULT_USER_IDENTIFIER;
}

function temporaryStateDirectory(): string {
	return join(tmpdir(), STATE_ROOT_DIRECTORY, `state-${processUserIdentifier()}`);
}

function compactCandidate(candidate: string | undefined): string | undefined {
	if (candidate === undefined) {
		return undefined;
	}
	const trimmed = candidate.trim();
	return trimmed.length === 0 ? undefined : trimmed;
}

function compactCandidates(candidates: readonly (string | undefined)[]): readonly string[] {
	const present: string[] = [];
	for (const candidate of candidates) {
		const compact = compactCandidate(candidate);
		if (compact !== undefined) {
			present.push(compact);
		}
	}
	return present;
}

/**
 * Resolves the Codex state directory precedence: `PLUGIN_DATA`, then the OS temporary fallback.
 */
export function codexStateCandidates(environment: ProcessEnvironment): readonly string[] {
	return compactCandidates([environment.PLUGIN_DATA, temporaryStateDirectory()]);
}

/**
 * Resolves the Antigravity state directory precedence: `PLUGIN_DATA`, then the artifact directory's scratch folder,
 * then the OS temporary fallback.
 *
 * A blank artifact directory is treated as absent, because joining it would resolve the scratch directory against the
 * harness's current working directory instead of the invocation's artifact root.
 */
export function antigravityStateCandidates(
	environment: ProcessEnvironment,
	artifactDirectoryPath: string | undefined,
): readonly string[] {
	const artifactDirectory = compactCandidate(artifactDirectoryPath);
	const scratchDirectory = artifactDirectory === undefined ? undefined : join(artifactDirectory, SCRATCH_DIRECTORY);
	return compactCandidates([environment.PLUGIN_DATA, scratchDirectory, temporaryStateDirectory()]);
}

export interface DedupeStoreOptions {
	readonly candidates: readonly string[];
}

/**
 * Creates the single filesystem implementation of the core's dedupe port.
 *
 * The first candidate directory that can be created and written becomes the store directory for the whole process.
 * Every failure is expressed as the core-owned state failure, and the store never throws for an expected condition.
 */
export function createDedupeStore(options: DedupeStoreOptions): DedupeStore {
	let directoryPromise: Promise<string | null> | undefined;
	const resolveDirectory = (): Promise<string | null> => {
		if (directoryPromise === undefined) {
			directoryPromise = resolveWritableDirectory(options.candidates);
		}
		return directoryPromise;
	};

	return {
		read: (sessionId) => new ResultAsync(readRecord(resolveDirectory, sessionId)),
		write: (sessionId, record) => new ResultAsync(writeRecord(resolveDirectory, sessionId, record)),
	};
}

async function canUseDirectory(directory: string): Promise<boolean> {
	try {
		await mkdir(directory, { recursive: true });
		await access(directory, constants.W_OK);
		return true;
	} catch {
		return false;
	}
}

async function resolveWritableDirectory(candidates: readonly string[]): Promise<string | null> {
	for (const candidate of candidates) {
		if (await canUseDirectory(candidate)) {
			return candidate;
		}
	}
	return null;
}

function recordFilePath(directory: string, sessionId: SessionId): string {
	return join(directory, `${sessionId.value}${RECORD_FILE_EXTENSION}`);
}

function isMissingFileError(error: Error): boolean {
	if (!("code" in error)) {
		return false;
	}
	const code = error.code;
	if (typeof code !== "string") {
		return false;
	}
	return code === "ENOENT" || code === "ENOTDIR";
}

async function readRecord(
	resolveDirectory: () => Promise<string | null>,
	sessionId: SessionId,
): Promise<Result<DedupeRecord | null, DedupeFailure>> {
	const directory = await resolveDirectory();
	if (directory === null) {
		return err(createStateUnavailableFailure("resolve_state_directory"));
	}

	let text: string;
	try {
		text = await readFile(recordFilePath(directory, sessionId), "utf8");
	} catch (error) {
		const original = error instanceof Error ? error : new Error("dedupe state read failed");
		if (isMissingFileError(original)) {
			return ok(null);
		}
		return err(createStateUnavailableFailure("read_state_record"));
	}

	const parsed = parseRecord(text);
	if (parsed.isErr()) {
		return ok(null);
	}
	return ok(parsed.value);
}

async function writeRecord(
	resolveDirectory: () => Promise<string | null>,
	sessionId: SessionId,
	record: DedupeRecord,
): Promise<Result<void, DedupeFailure>> {
	const directory = await resolveDirectory();
	if (directory === null) {
		return err(createStateUnavailableFailure("resolve_state_directory"));
	}

	const target = recordFilePath(directory, sessionId);
	const temporary = `${target}.${String(process.pid)}.${randomUUID()}.tmp`;
	try {
		const handle = await open(temporary, "w");
		try {
			await handle.writeFile(encodeRecord(record), "utf8");
			await handle.sync();
		} finally {
			await handle.close();
		}
		await rename(temporary, target);
	} catch {
		await rm(temporary, { force: true }).catch(() => undefined);
		return err(createStateUnavailableFailure("write_state_record"));
	}
	return ok(undefined);
}
