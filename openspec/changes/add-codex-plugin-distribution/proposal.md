## Why

`ai-disclosure` skill 依赖一个本地 MCP tool，但仓库当前没有能够同时安装 skill 并配置 MCP server
的分发单元。要求用户手工复制 skill、维护包含绝对路径的客户端配置，不仅安装脆弱，也会让 skill 与
server 的契约被独立升级而发生漂移。

## What Changes

- 将 skill 与本地 model-context MCP server 打包为一个带版本的 Codex Plugin。
- 增加由 plugin 管理的 MCP 声明，以可迁移的相对路径启动随包发布的 Deno stdio server，并转发 支持的
  Codex context 环境变量。
- 提供 Codex marketplace 安装入口，使用户通过一次显式、可审计的操作安装 skill 与 MCP 声明。
- 将 Deno 与 Codex Plugin 支持声明为安装前置条件，不在 skill 激活时尝试安装可执行依赖。
- 补充安装、验证、升级和卸载文档，并在 MCP server 不可用时继续保留 model-free fallback。

## Capabilities

### New Capabilities

- `codex-plugin-distribution`: 定义 AI Disclosure 的 Codex Plugin 原子打包、安装、MCP 启动和
  不可用降级行为。

### Modified Capabilities

无。

## Impact

- 在仓库中增加 Codex Plugin、MCP 声明和 marketplace entry。
- 可能将规范的 skill 文件迁移到 plugin 惯用的 skill 目录，并同步更新文档与测试。
- 继续保持 disclosure policy 与 MCP implementation 分离，不修改 MCP tool schema 或 disclosure
  wording。
- 继续要求本地 Deno runtime，并在首次运行时解析 lockfile 固定的依赖。
