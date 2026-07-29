import { z } from "zod";

const StableVersionSchema = z.string().regex(/^\d+\.\d+\.\d+$/);
const WranglerTaskSchema = z.string().transform((task, context) => {
	const match = /(?:^|\s)npm:wrangler@\^(\d+\.\d+\.\d+)(?:\s|$)/.exec(task);
	const parsedVersion = StableVersionSchema.safeParse(match?.[1]);
	if (!parsedVersion.success) {
		context.addIssue({ code: "custom", message: "Wrangler must use a stable compatible range." });
		return z.NEVER;
	}
	return parsedVersion.data;
});
const DenoConfigSchema = z.object({
	tasks: z.object({ wrangler: WranglerTaskSchema }).passthrough(),
}).passthrough();
export const WranglerRegistrySchema = z.object({ version: StableVersionSchema }).passthrough();

export function parseWranglerDeclaredVersion(configText: string): string {
	return DenoConfigSchema.parse(JSON.parse(configText)).tasks.wrangler;
}

export function parseWranglerLatestVersion(registryValue: unknown): string {
	return WranglerRegistrySchema.parse(registryValue).version;
}

export function formatWranglerFreshness(declaredVersion: string, latestVersion: string): string {
	return declaredVersion === latestVersion
		? `wrangler ${declaredVersion} is current.`
		: `wrangler ${declaredVersion} -> ${latestVersion}`;
}
