## 1. 验证 Codex Plugin 布局

- [ ] 1.1 使用临时隔离的 Codex configuration 验证最小 `.codex-plugin/plugin.json`、`.mcp.json` 和
      marketplace manifest schema
- [ ] 1.2 验证 marketplace local source 能否指向仓库根目录；若不支持，先更新 `design.md` 再采用
      不复制 canonical source 的兼容布局
- [ ] 1.3 确定稳定的 marketplace name、plugin version 和安装命令，并记录验证所用的 Codex version

## 2. 建立 Plugin 分发结构

- [ ] 2.1 将规范的 disclosure policy 移至 `skills/ai-disclosure/SKILL.md`，确保仓库只保留一个
      可维护的 policy source
- [ ] 2.2 增加 `.codex-plugin/plugin.json`，声明 plugin metadata、skill collection 与 MCP
      declaration
- [ ] 2.3 增加 `.mcp.json`，通过相对路径和 plugin-root `cwd` 启动 Deno stdio server
- [ ] 2.4 在 MCP declaration 中显式转发所有受支持的 Codex model-context environment variables
- [ ] 2.5 增加 `.agents/plugins/marketplace.json`，提供可由 Codex CLI 注册和安装的 `ai-disclosure`
      plugin entry

## 3. 自动化验证

- [ ] 3.1 增加 manifest validation tests，验证 JSON 结构、plugin references 与 server entry point
      均存在
- [ ] 3.2 增加 relocatability tests，拒绝 manifest 中的绝对开发路径并验证 plugin-relative `cwd`
- [ ] 3.3 增加 policy source test，确保 plugin 只暴露一个 canonical `ai-disclosure` skill
- [ ] 3.4 扩展 MCP startup tests，验证声明的 Deno command 能启动 server 且既有 tool/resource
      contract 保持不变
- [ ] 3.5 增加使用 temporary Codex home 的 plugin installation smoke task，避免修改开发者真实配置

## 4. 文档与迁移

- [ ] 4.1 更新 `README.md`，记录 Deno/Codex prerequisites、marketplace registration、plugin
      installation 与首次验证流程
- [ ] 4.2 记录 plugin upgrade、removal 和从根目录 `SKILL.md` 迁移到 canonical skill path 的步骤
- [ ] 4.3 更新 `ARCHITECTURE.md` 中的组件路径与 Plugin composition boundary
- [ ] 4.4 在 skill metadata 中声明 Codex Plugin 与 Deno compatibility，并继续保留 MCP unavailable
      fallback
- [ ] 4.5 明确说明 skill activation 不会安装 runtime、下载 executable 或修改 Codex configuration

## 5. 最终验证

- [ ] 5.1 运行 `deno task fmt` 并确认 TypeScript、JSON 与 Markdown formatting 符合项目配置
- [ ] 5.2 运行 `deno task check` 和 `deno task test`
- [ ] 5.3 运行隔离的 Codex Plugin installation smoke task，验证 skill discovery 与 MCP registration
- [ ] 5.4 查询 MCP model-context tool，验证 known、unknown 和 unavailable behavior 未发生回归
- [ ] 5.5 运行 `openspec validate add-codex-plugin-distribution --type change --strict` 并修复所有
      artifact errors
