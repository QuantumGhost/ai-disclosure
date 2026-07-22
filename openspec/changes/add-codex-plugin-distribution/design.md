## Context

仓库当前同时包含根目录下的 `SKILL.md` 与 Deno stdio MCP server。Skill 在需要模型名称时调用
`get_coding_agent_model_context`，但用户必须分别安装 skill 和配置 server；旧文档中的配置还依赖
本机绝对路径。Agent Skills 规范只描述 skill 内容与兼容性，不定义 MCP dependency installation。

Codex Plugin 提供了更高一层的组合边界：plugin manifest 可以同时引用 `skills/` 与 `.mcp.json`，
marketplace 则提供显式安装入口。当前 server 必须读取本地 Codex process 可见的 context，因此不能用
hosted MCP 代替本地 stdio server。

## Goals / Non-Goals

**Goals:**

- 使用一个带版本的 Codex Plugin 原子分发 skill 与 MCP 声明。
- 让 MCP 启动配置不依赖 clone 位置或用户本机绝对路径。
- 保持 disclosure policy、MCP adapter 和 context provider 的现有职责边界。
- 明确 Deno、环境变量转发和用户信任确认等运行前提。
- 为安装、升级、卸载和 unavailable fallback 提供可验证行为。

**Non-Goals:**

- 定义跨 Codex、Claude、VS Code 等客户端的通用 Skill + MCP 安装规范。
- 在 skill 激活时自动安装 Deno、下载可执行文件或修改用户配置。
- 将本地 context server 改为 hosted MCP server。
- 修改 `get_coding_agent_model_context` 的输入输出契约或 disclosure wording。
- 在本次变更中发布到公共 Codex marketplace 或 MCP Registry。

## Decisions

1. 使用 Codex Plugin 作为组合与版本边界。

   仓库增加 `.codex-plugin/plugin.json`，由它引用规范的 skill collection 和 `.mcp.json`。Plugin
   version 同时约束 policy 与 server declaration，避免独立安装造成契约漂移。

   备选方案是仅在 README 中保留 `codex mcp add` 命令，但这仍然需要两套安装与升级流程；另一个
   备选方案是在 `SKILL.md` metadata 中加入自定义 MCP 字段，但 Agent Skills client 不会标准化执行
   该字段。

2. 将规范的 skill 放在 `skills/ai-disclosure/SKILL.md`，只保留一个 policy source。

   Plugin 使用惯用的 `skills/` collection 布局，README、architecture documentation 与测试引用新的
   canonical path。实现不得复制两份可独立编辑的 disclosure policy。直接依赖根目录 `SKILL.md` 的
   用户需要按迁移文档改用 plugin 安装或新的 skill path。

   备选方案是保留根文件并在 plugin 目录复制一份，但长期会产生 policy drift；使用 symlink 则会带来
   跨平台和打包兼容性问题。

3. MCP declaration 使用相对路径启动随 plugin 分发的 Deno server。

   `.mcp.json` 以 plugin root 为 `cwd`，执行 `deno run --allow-env --allow-read main.ts`，并显式转发
   `CODEX_MODEL_CONTEXT_FILE`、`CODEX_MODEL_CONTEXT`、`CODEX_MODEL` 和
   `CODEX_REASONING_LEVEL`。配置不得包含开发者工作区的绝对路径。

   Deno 仍是外部前置条件。沿用源码启动符合当前 Deno-first、无额外 bundling step 的设计；发布平台
   二进制会增加构建、签名和多平台 release matrix，不属于本次范围。

4. 仓库提供可由 Codex CLI 注册的 marketplace manifest。

   `.agents/plugins/marketplace.json` 暴露 `ai-disclosure` plugin source。优先让仓库根目录同时作为
   plugin root，以避免复制 server source。实现开始时需要使用隔离的 Codex home 验证 marketplace
   loader 是否接受指向根目录的 local source；如果当前 Codex schema 不接受，则采用仅改变分发布局、
   不复制 canonical source 的最小兼容结构，并在实现前更新本设计。

5. 安装必须显式，运行失败必须安全降级。

   Marketplace/Plugin installation 是唯一会注册 MCP server 的步骤。Skill activation 不得修改配置或
   安装 runtime。Deno 缺失、server 启动失败或 context unavailable 时，现有 model-free fallback 继续
   生效，且不得推断 model 或 reasoning data。

6. 使用静态验证与隔离 smoke test 覆盖分发契约。

   Deno tests 解析 plugin 与 marketplace JSON，验证引用路径存在、路径为相对路径、MCP server 名称及
   context environment allowlist 正确，并继续运行现有 protocol smoke test。Codex CLI 的端到端安装
   验证使用临时隔离配置，避免修改开发者真实的 Codex configuration。

## Risks / Trade-offs

- [Codex Plugin schema 仍可能演进] → 对 manifest 采用最小字段集，并在测试与文档中记录验证过的 Codex
  version。
- [仓库根目录作为 marketplace plugin source 可能不受支持] → 首先做隔离验证；失败时重新评估布局，
  不通过复制 canonical source 绕过问题。
- [移动根目录 `SKILL.md` 会影响直接路径消费者] → 在 README 中提供迁移说明，并将 plugin 安装作为
  canonical usage。
- [Deno 未安装或首次依赖解析失败] → 在 compatibility 与安装文档中显式列出前置条件，并验证错误不会
  导致伪造 model disclosure。
- [广泛的 `--allow-env` 与 `--allow-read` 权限增加本地权限面] → 保持与现有 provider 需求一致，并在
  后续能够稳定确定 context file path 时再收窄权限。

## Migration Plan

1. 在隔离的 Codex configuration 下验证最小 plugin 与 marketplace 布局。
2. 增加 plugin manifest、MCP declaration 和 marketplace manifest。
3. 将 skill 移至 canonical collection path，并更新所有仓库引用。
4. 增加 manifest validation、relative-path 和 MCP startup tests。
5. 更新安装、验证、升级、卸载、前置条件和迁移文档。
6. 运行 Deno formatting、type checking、tests，并执行隔离的 Codex plugin install smoke test。

Rollback 时移除 plugin/marketplace manifests，将 skill 恢复到原路径，并保留现有 MCP server source；
不存在持久化数据迁移。

## Open Questions

- 当前 Codex marketplace schema 是否允许 manifest 中的 local plugin source 指向 marketplace root。
- 发布仓库确定后，marketplace name 与 Git source 应采用哪个稳定 publisher namespace。
