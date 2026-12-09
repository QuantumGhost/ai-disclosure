import { describe, expect, it } from "vitest";

import {
	appendCodexHookTrust,
	buildAntigravityCommand,
	buildCodexExecCommand,
	buildCodexMarketplaceAddCommand,
	buildCodexPluginAddCommand,
	buildHarnessEnvironment,
	buildPiCommand,
	CODEX_PLUGIN_SELECTOR,
	type CodexHookTrustEntry,
	EvalTranscriptIssue,
	filterCodexConfig,
	PI_THINKING_LEVEL,
	parseAntigravityTranscript,
	parseCodexHookList,
	parseCodexTranscript,
	parseHarnessVersion,
	parsePiTranscript,
	pluginHookTrustEntries,
	pureModelId,
} from "./_args.ts";

const MODEL = "gpt-6.2-sol";

describe("command builders", () => {
	it("builds the codex exec invocation", () => {
		expect(buildCodexExecCommand({ modelId: MODEL, workspace: "/w", prompt: "hello" })).toEqual({
			command: "codex",
			args: ["exec", "--json", "-C", "/w", "-m", MODEL, "-s", "read-only", "--skip-git-repo-check", "hello"],
		});
	});

	it("builds the local marketplace and plugin commands", () => {
		expect(buildCodexMarketplaceAddCommand("/repo")).toEqual({
			command: "codex",
			args: ["plugin", "marketplace", "add", "/repo"],
		});
		expect(buildCodexPluginAddCommand()).toEqual({
			command: "codex",
			args: ["plugin", "add", CODEX_PLUGIN_SELECTOR],
		});
	});

	it("builds the agy print-mode invocation with the prompt attached to the flag", () => {
		expect(buildAntigravityCommand({ modelId: "gemini-4-neon-low", prompt: "draft" })).toEqual({
			command: "agy",
			args: ["--output-format", "json", "--model", "gemini-4-neon-low", "--print=draft"],
		});
	});

	it("builds the injected pi invocation", () => {
		expect(
			buildPiCommand({
				agentDir: "/agent",
				skillPath: "/skill/SKILL.md",
				extensionPath: "/plugin/extension.mjs",
				modelId: "opencode-go/deepseek-v4.1-flash",
				prompt: "draft",
			}),
		).toEqual({
			command: "pi",
			args: [
				"--agent-dir",
				"/agent",
				"--no-extensions",
				"--no-skills",
				"--no-session",
				"-p",
				"--mode",
				"json",
				"--model",
				"opencode-go/deepseek-v4.1-flash",
				"--thinking",
				PI_THINKING_LEVEL,
				"-e",
				"/plugin/extension.mjs",
				"--skill",
				"/skill/SKILL.md",
				"draft",
			],
		});
	});

	it("omits the extension for a model-free pi invocation", () => {
		const command = buildPiCommand({
			agentDir: "/agent",
			skillPath: "/skill/SKILL.md",
			extensionPath: null,
			modelId: "opencode-go/deepseek-v4.1-flash",
			prompt: "draft",
		});
		expect(command.args).not.toContain("-e");
		expect(command.args.slice(-3)).toEqual(["--skill", "/skill/SKILL.md", "draft"]);
	});
});

const USER_CONFIG = `model = "gpt-6.2-sol"
model_provider = "cliproxyapi"
notify = ["/Applications/notify.app"]

[model_providers.cliproxyapi]
name = "cliproxyapi"
base_url = "https://example.invalid/v1"

[mcp_servers.anysearch]
url = "https://api.anysearch.com/mcp"

[mcp_servers.anysearch.http_headers]
Authorization = "Bearer redacted"

[hooks.state."/home/user/.codex/hooks.json:session_start:0:0"]
trusted_hash = "sha256:abc"

[projects."/repo"]
trust_level = "trusted"
`;

describe("filterCodexConfig", () => {
	it("drops MCP servers, hook trust, and the notifier while keeping the model provider", () => {
		const filtered = filterCodexConfig(USER_CONFIG);

		expect(filtered).toContain('model_provider = "cliproxyapi"');
		expect(filtered).toContain("[model_providers.cliproxyapi]");
		expect(filtered).toContain('base_url = "https://example.invalid/v1"');
		expect(filtered).toContain('trust_level = "trusted"');
		expect(filtered).not.toContain("mcp_servers");
		expect(filtered).not.toContain("Authorization");
		expect(filtered).not.toContain("hooks.state");
		expect(filtered).not.toContain("notify");
	});

	it("terminates the filtered text with exactly one newline", () => {
		expect(filterCodexConfig('model = "x"\n\n\n').endsWith('"\n')).toBe(true);
		expect(filterCodexConfig("").endsWith("\n")).toBe(true);
	});
});

describe("appendCodexHookTrust", () => {
	const entries: readonly CodexHookTrustEntry[] = [
		{
			key: "ai-disclosure@quantumlab:hooks/hooks.json:session_start:0:0",
			trustedHash: "sha256:a",
			trustedContentHash: "sha256:b",
		},
		{
			key: "ai-disclosure@quantumlab:hooks/hooks.json:user_prompt_submit:0:0",
			trustedHash: "sha256:c",
			trustedContentHash: "sha256:b",
		},
	];

	it("appends one trusted hooks.state table per entry", () => {
		const config = appendCodexHookTrust('model = "x"\n', entries);

		expect(config).toContain('[hooks.state."ai-disclosure@quantumlab:hooks/hooks.json:session_start:0:0"]');
		expect(config).toContain('trusted_hash = "sha256:a"');
		expect(config).toContain('trusted_content_hash = "sha256:b"');
		expect(config.split("[hooks.state.")).toHaveLength(3);
	});

	it("leaves the configuration untouched when there is nothing to trust", () => {
		expect(appendCodexHookTrust('model = "x"\n', [])).toBe('model = "x"\n');
	});
});

describe("parseCodexHookList", () => {
	const response = [
		'{"id":1,"result":{"userAgent":"eval/0.174.0","codexHome":"/tmp/home"}}',
		'{"method":"remoteControl/status/changed","params":{"status":"disabled"}}',
		JSON.stringify({
			id: 2,
			result: {
				data: [
					{
						cwd: "/w",
						hooks: [
							{
								key: "ai-disclosure@quantumlab:hooks/hooks.json:session_start:0:0",
								currentHash: "sha256:command/sha256:content",
							},
						],
						warnings: [],
						errors: [],
					},
				],
			},
		}),
	].join("\n");

	it("reads the hook list response and splits the combined hash", () => {
		const parsed = parseCodexHookList(response);
		expect(parsed.isOk()).toBe(true);
		if (parsed.isOk()) {
			expect(parsed.value).toEqual([
				{
					key: "ai-disclosure@quantumlab:hooks/hooks.json:session_start:0:0",
					trustedHash: "sha256:command",
					trustedContentHash: "sha256:content",
				},
			]);
		}
	});

	it("keeps only the ai-disclosure plugin entries", () => {
		const parsed = parseCodexHookList(response);
		if (parsed.isOk()) {
			expect(pluginHookTrustEntries(parsed.value)).toHaveLength(1);
			expect(
				pluginHookTrustEntries([
					{ key: "/home/user/.codex/hooks.json:stop:0:0", trustedHash: "a", trustedContentHash: "b" },
				]),
			).toEqual([]);
		}
	});

	it("rejects a combined hash without a content part", () => {
		const malformed = JSON.stringify({
			id: 2,
			result: { data: [{ cwd: "/w", hooks: [{ key: "k", currentHash: "sha256:only" }], warnings: [], errors: [] }] },
		});
		const parsed = parseCodexHookList(malformed);
		expect(parsed.isErr()).toBe(true);
		if (parsed.isErr()) {
			expect(parsed.error.transcriptIssue).toBe(EvalTranscriptIssue.MalformedHookList);
		}
	});

	it("rejects output that carries no hook list response", () => {
		expect(parseCodexHookList("not json\n[1,2,3]").isErr()).toBe(true);
		expect(parseCodexHookList("").isErr()).toBe(true);
	});
});

describe("parseCodexTranscript", () => {
	it("reads the final assistant message and skips informational lines", () => {
		const stream = [
			"Reading additional input from stdin...",
			'{"type":"thread.started","thread_id":"abc"}',
			'{"type":"item.completed","item":{"id":"item_0","type":"agent_message","text":"working"}}',
			'{"type":"item.completed","item":{"id":"item_1","type":"agent_message","text":"final answer"}}',
			'{"type":"turn.completed","usage":{"input_tokens":1}}',
		].join("\n");

		const parsed = parseCodexTranscript(stream);
		expect(parsed.isOk()).toBe(true);
		if (parsed.isOk()) {
			expect(parsed.value.assistantText).toBe("final answer");
			expect(parsed.value.failed).toBe(false);
			expect(parsed.value.injectionObserved).toBe(false);
		}
	});

	it("marks a failed turn", () => {
		const stream = [
			'{"type":"item.completed","item":{"id":"item_0","type":"agent_message","text":"partial"}}',
			'{"type":"turn.failed","error":{"message":"boom"}}',
		].join("\n");
		const parsed = parseCodexTranscript(stream);
		expect(parsed.isOk()).toBe(true);
		if (parsed.isOk()) {
			expect(parsed.value.failed).toBe(true);
		}
	});

	it("rejects a stream without an assistant message", () => {
		const parsed = parseCodexTranscript('{"type":"turn.completed"}');
		expect(parsed.isErr()).toBe(true);
		if (parsed.isErr()) {
			expect(parsed.error.transcriptIssue).toBe(EvalTranscriptIssue.MissingAssistantMessage);
		}
	});
});

describe("parseAntigravityTranscript", () => {
	it("reads the result object", () => {
		const parsed = parseAntigravityTranscript(
			'{"conversation_id":"c1","status":"SUCCESS","response":"**AI disclosure**: x","duration_seconds":1}',
		);
		expect(parsed.isOk()).toBe(true);
		if (parsed.isOk()) {
			expect(parsed.value.assistantText).toBe("**AI disclosure**: x");
			expect(parsed.value.conversationId).toBe("c1");
			expect(parsed.value.failed).toBe(false);
		}
	});

	it("marks a non-success result as failed", () => {
		const parsed = parseAntigravityTranscript(
			'{"conversation_id":"","status":"ERROR","response":"","error":"authentication failed"}',
		);
		expect(parsed.isOk()).toBe(true);
		if (parsed.isOk()) {
			expect(parsed.value.failed).toBe(true);
		}
	});

	it("rejects a payload that is not a result object", () => {
		const parsed = parseAntigravityTranscript("Error: something went wrong");
		expect(parsed.isErr()).toBe(true);
		if (parsed.isErr()) {
			expect(parsed.error.transcriptIssue).toBe(EvalTranscriptIssue.MalformedTranscript);
		}
	});
});

describe("parsePiTranscript", () => {
	const agentEnd = JSON.stringify({
		type: "agent_end",
		messages: [
			{ role: "system", content: "", sections: { ai_disclosure: "<ai_disclosure_model_context>" } },
			{ role: "user", content: [{ type: "text", text: "draft" }] },
			{
				role: "assistant",
				content: [
					{ type: "thinking", thinking: "plan" },
					{ type: "text", text: "first" },
				],
			},
			{ role: "assistant", content: [{ type: "text", text: "final" }] },
		],
	});

	it("reads the last assistant message from agent_end and detects the injected section", () => {
		const parsed = parsePiTranscript(
			[
				'{"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"fg"}}',
				JSON.stringify({
					type: "message_end",
					message: { role: "assistant", content: [{ type: "text", text: "final" }] },
				}),
				agentEnd,
			].join("\n"),
		);

		expect(parsed.isOk()).toBe(true);
		if (parsed.isOk()) {
			expect(parsed.value.assistantText).toBe("final");
			expect(parsed.value.injectionObserved).toBe(true);
			expect(parsed.value.failed).toBe(false);
		}
	});

	it("reports no injection when agent_end carries a system message without the section", () => {
		const parsed = parsePiTranscript(
			'{"type":"agent_end","messages":[{"role":"system","content":"prompt","sections":{"preamble":"x"}},{"role":"assistant","content":[{"type":"text","text":"answer"}]}]}',
		);
		expect(parsed.isOk()).toBe(true);
		if (parsed.isOk()) {
			expect(parsed.value.injectionObserved).toBe(false);
			expect(parsed.value.assistantText).toBe("answer");
		}
	});

	it("falls back to message_end when the run produced no agent_end", () => {
		const parsed = parsePiTranscript(
			'{"type":"message_end","message":{"role":"assistant","content":[{"type":"text","text":"partial"}],"sections":{"ai_disclosure":"x"}}}',
		);
		expect(parsed.isOk()).toBe(true);
		if (parsed.isOk()) {
			expect(parsed.value.assistantText).toBe("partial");
			expect(parsed.value.injectionObserved).toBe(true);
		}
	});

	it("reports no injection when the transcript has no ai_disclosure section", () => {
		const parsed = parsePiTranscript(
			'{"type":"agent_end","messages":[{"role":"assistant","content":[{"type":"text","text":"model-free"}]}]}',
		);
		expect(parsed.isOk()).toBe(true);
		if (parsed.isOk()) {
			expect(parsed.value.injectionObserved).toBe(false);
		}
	});

	it("rejects a stream without an assistant message", () => {
		const parsed = parsePiTranscript('{"type":"agent_end","messages":[{"role":"user","content":[]}]}');
		expect(parsed.isErr()).toBe(true);
		if (parsed.isErr()) {
			expect(parsed.error.transcriptIssue).toBe(EvalTranscriptIssue.MissingAssistantMessage);
		}
		expect(parsePiTranscript("no events").isErr()).toBe(true);
	});
});

describe("helpers", () => {
	it("reduces a provider-qualified selector to the pure model identifier", () => {
		expect(pureModelId("opencode-go/deepseek-v4.1-flash")).toBe("deepseek-v4.1-flash");
		expect(pureModelId("gemini-4-neon-low")).toBe("gemini-4-neon-low");
	});

	it("extracts a numeric harness version", () => {
		expect(parseHarnessVersion("codex-cli 0.174.0")).toBe("0.174.0");
		expect(parseHarnessVersion("1.5.26")).toBe("1.5.26");
		expect(parseHarnessVersion("no version here")).toBe("unknown");
	});

	it("builds a child environment without undefined values and with overrides winning", () => {
		expect(
			buildHarnessEnvironment({ PATH: "/bin", HOME: undefined, KEEP: "1" }, { HOME: "/tmp/home", EXTRA: "2" }),
		).toEqual({ PATH: "/bin", KEEP: "1", HOME: "/tmp/home", EXTRA: "2" });
	});
});
