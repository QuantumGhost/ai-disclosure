import { codexStateCandidates, createDedupeStore } from "../_state_store.ts";
import { main } from "./hook.ts";

await main(createDedupeStore({ candidates: codexStateCandidates(process.env) }));
