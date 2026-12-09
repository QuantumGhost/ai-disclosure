import { antigravityStateCandidates, createDedupeStore } from "../_state_store.ts";
import { main } from "./hook.ts";

await main((artifactDirectoryPath) =>
	createDedupeStore({ candidates: antigravityStateCandidates(process.env, artifactDirectoryPath) }),
);
