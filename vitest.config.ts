import { defineConfig } from "vitest/config";

/**
 * The unit-test globs.
 *
 * Unit tests are colocated with the package or tooling module they exercise, so the unit project discovers both the
 * `src/` and `scripts/` trees.
 */
export const UNIT_TEST_INCLUDE: readonly string[] = ["src/**/*.test.ts", "scripts/**/*.test.ts"];

/**
 * The integration-test globs. Every integration test lives under the root `tests/` tree.
 */
export const INTEGRATION_TEST_INCLUDE: readonly string[] = ["tests/**/*.test.ts"];

/**
 * The live harness runners need credentials and network access and never run in a deterministic suite.
 *
 * They are excluded from every coverage threshold, and the evaluation command entry module is excluded with them
 * because it only wires those runners to the report writer.
 */
export const LIVE_RUNNER_MODULES: readonly string[] = [
	"src/eval/run.ts",
	"src/eval/_runners/_execution.ts",
	"src/eval/_runners/antigravity.ts",
	"src/eval/_runners/codex.ts",
	"src/eval/_runners/pi.ts",
];

/**
 * Entry modules are process edges that the integration suite exercises through the built bundles, so they are
 * excluded from the unit threshold instead of being counted as unexercised branch coverage.
 */
export const ENTRY_MODULE_EXCLUDE: readonly string[] = [
	"**/*.test.ts",
	"src/adapters/*/cli.ts",
	...LIVE_RUNNER_MODULES,
];

/**
 * The live harness runners need credentials and network access and never run in a deterministic suite, so they are
 * excluded from every coverage threshold.
 */
export const LIVE_RUNNER_EXCLUDE: readonly string[] = ["**/*.test.ts", ...LIVE_RUNNER_MODULES];

/**
 * Two projects, selectable with `--project unit` and `--project integration`.
 *
 * The coverage thresholds live in `vitest.unit.config.ts` and `vitest.integration.config.ts`, so each project enforces
 * its own line, branch, and function floor instead of inheriting the other's number.
 */
export default defineConfig({
	test: {
		projects: [
			{
				test: {
					name: "unit",
					environment: "node",
					include: [...UNIT_TEST_INCLUDE],
				},
			},
			{
				test: {
					name: "integration",
					environment: "node",
					include: [...INTEGRATION_TEST_INCLUDE],
					testTimeout: 120_000,
					hookTimeout: 120_000,
				},
			},
		],
	},
});
