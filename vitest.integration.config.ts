import { defineConfig } from "vitest/config";

import { INTEGRATION_TEST_INCLUDE, LIVE_RUNNER_EXCLUDE } from "./vitest.config.ts";

/**
 * The runtime modules the integration suite exercises in-process with real I/O.
 *
 * The list is deliberately explicit: each module here is loaded directly by an integration test, while the process
 * edges (the adapter CLI entry modules, `_process.ts`, `build.ts`, and `sync_skills.ts`) are exercised black-box through
 * the committed bundles and commands and are therefore not counted as unexercised in-process branches.
 */
const INTEGRATION_COVERAGE_INCLUDE: readonly string[] = [
	"src/adapters/_pipeline.ts",
	"src/adapters/_state_store.ts",
	"src/adapters/codex/_input.ts",
	"src/adapters/codex/hook.ts",
	"src/adapters/antigravity/_input.ts",
	"src/adapters/antigravity/hook.ts",
	"src/adapters/pi/_projection.ts",
	"src/adapters/pi/extension.ts",
	"scripts/build.ts",
	"scripts/check/architecture.ts",
	"src/eval/_runners/_workspace.ts",
];

/**
 * The integration project with its own V8 coverage profile and thresholds.
 *
 * The integration suite drives the filesystem dedupe store, directory precedence, hook process wiring, the bundle
 * build, and the built `.mjs` bundles, so it enforces 80% lines, branches, and functions while writing its raw profile
 * to `coverage/integration/`. The live harness runners are excluded because they need credentials and network access.
 */
export default defineConfig({
	test: {
		name: "integration",
		environment: "node",
		include: [...INTEGRATION_TEST_INCLUDE],
		testTimeout: 120_000,
		hookTimeout: 120_000,
		coverage: {
			provider: "v8",
			enabled: true,
			reportsDirectory: "coverage/integration",
			reporter: ["text", "json", "html"],
			include: [...INTEGRATION_COVERAGE_INCLUDE],
			exclude: [...LIVE_RUNNER_EXCLUDE],
			thresholds: {
				lines: 80,
				branches: 80,
				functions: 80,
				statements: 80,
			},
		},
	},
});
