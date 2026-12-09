import { defineConfig } from "vitest/config";

import { ENTRY_MODULE_EXCLUDE, UNIT_TEST_INCLUDE } from "./vitest.config.ts";

const UNIT_COVERAGE_INCLUDE: readonly string[] = ["src/**/*.ts", "scripts/**/*.ts"];

/**
 * Modules that exist only to touch external state.
 *
 * A unit test is I/O-free by definition, so the filesystem dedupe store, the bundle build, synchronization, and
 * freshness runners, and the repository gate's directory walk are measured by the integration project instead of being
 * counted as unexercised unit branches. The process edge and the engine check are not listed here: their stream and
 * outcome construction is injected, so the unit project measures them directly.
 */
const IO_BOUNDARY_MODULE_EXCLUDE: readonly string[] = [
	"src/adapters/_process.ts",
	"src/adapters/_state_store.ts",
	"src/eval/_runners/_workspace.ts",
	"scripts/build.ts",
	"scripts/check/architecture.ts",
];

/**
 * The unit project with its own V8 coverage profile and thresholds.
 *
 * The unit suite covers the pure core, the adapters' boundary, pipeline, and rendering logic, and the pure repository
 * tooling helpers, so it enforces 90% lines, branches, and functions over `src/` and `scripts/` while writing its raw
 * profile to `coverage/unit/`.
 */
export default defineConfig({
	test: {
		name: "unit",
		environment: "node",
		include: [...UNIT_TEST_INCLUDE],
		coverage: {
			provider: "v8",
			enabled: true,
			reportsDirectory: "coverage/unit",
			reporter: ["text", "json", "html"],
			include: [...UNIT_COVERAGE_INCLUDE],
			exclude: [...ENTRY_MODULE_EXCLUDE, ...IO_BOUNDARY_MODULE_EXCLUDE],
			thresholds: {
				lines: 90,
				branches: 90,
				functions: 90,
				statements: 90,
			},
		},
	},
});
