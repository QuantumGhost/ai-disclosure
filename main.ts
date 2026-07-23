import { startProcessRuntime } from "./src/process/main.ts";

if (import.meta.main) {
	await startProcessRuntime();
}
