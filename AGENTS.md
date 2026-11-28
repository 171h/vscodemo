# AGENTS.md — VSCodemo AI 开发指南

本文件定义 VSCodemo 的仓库级 AI 协作要求与工程约束，进入仓库后先读。协作流程见手册，领域细节见对应指南。Claude、Copilot、Cursor、Codex 等平台专属说明只补充平台所需格式，并引用本文件。

## 文档地图

| 入口 | 何时读 |
| --- | --- |
| [AI 协作与交付手册](docs/ai/ai-collaboration-playbook.md) | 接任务、隔离工作区、提交、验证、评审、合并与交付 |
| [开发与构建](docs/guide/index.md) | 初始化宿主、增量更新或打包 |
| [扩展贡献 Ribbon](docs/guide/ribbon-contribution.md) | 调整 Ribbon 布局、贡献格式或扩展命令 |
| [实现记录](docs/implementation/index.md)与[补丁说明](patches/README.md) | 调整核心补丁、核对内部 API 或检查两套基线 |
| [发布记录](docs/changelog/index.md)与[版本锁](upstream.lock.json) | 升级上游、确认版本或准备发布 |
| [PR 构建](.github/workflows/pr-build.yml)与[发行构建](.github/workflows/release-vscode.yml) | 核对 PR 产物验证、发行路径与实际 CI 状态 |

## 协作语言

默认使用中文呈现进度、计划、可见分析摘要、评审结果、取舍、交付与复盘。用户明确要求英文时再切换。代码标识符、命令、日志、错误信息、第三方 API 名称与提交 type/scope 保留原文，必要时用中文解释。

## 项目边界与分层

VSCodemo 是基于 VS Code 与 VSCodium 的扩展开发和调试宿主。维护范围包括 Ribbon 扩展点、产品品牌隔离及其构建适配。调试目标扩展由各自的仓库启动，避免 Extension Development Host 同时加载两个副本。

| 层 | 权威位置 | 职责 |
| --- | --- | --- |
| L4 | `product/product.override.json` | 品牌与 product.json 覆盖 |
| L3 | 独立扩展仓库 | 使用公开扩展 API 实现业务功能 |
| L2 | `patches/` | Ribbon 扩展点、品牌与构建适配 |
| L1 | `vscodium/` 子模块 | VSCodium 构建链 |
| L0 | `vscode/` 忽略目录 | 上游源码检出及本地验证工作副本 |

1. **上游源码改动只通过可追踪的补丁落地**。实施时优先使用扩展 API，其次使用产品覆盖，必须改核心时优先增加最小注入点，最后才修改核心行为。任何 `vscode/` 工作副本改动都不得直接入库。
2. **版本以 `upstream.lock.json` 为准**。通过 `bash scripts/upgrade.sh <vscodium-release>` 升级，版本锁、子模块指针和重做的补丁归入同一个 `build(upstream)` 提交。
3. **裁剪须先做依赖闭包分析并登记**。检查 `MainThread*`、`ExtHost*`、服务注入和静态导入。目前未启用裁剪机制。若恢复裁剪，先恢复清单与生成流程，以 `removals.json` 维护移除项，`patches/generated/` 只由脚本生成。
4. **维护可追溯记录**。新增或修改手写补丁时更新[实现记录](docs/implementation/index.md)的补丁登记表。上游升级时更新[发布记录](docs/changelog/index.md)。
5. **保持对扩展开放的契约兼容**。修改 Ribbon 时检查 `contributes.ribbon`、命令参数和已保存布局的兼容性，记录外部可见的变化。补丁中的源码沿用上游命名、NLS、事件及资源释放约定。

## 补丁与 GitHub Actions

开发路径由 `scripts/prepare.sh` 将本仓库补丁应用到干净的 VS Code 检出。发行路径由 `scripts/build.sh` 先应用 VSCodium 官方补丁，再应用同步到 `vscodium/patches/user/` 的本仓库补丁。

- 改补丁前检查同一文件是否被 `vscodium/patches/` 或本仓库的发行专用补丁修改。避开官方补丁改写的上下文，必要时提供适用于发行基线的补丁。
- 按应用顺序在干净 VS Code 和已应用 VSCodium 官方补丁的基线上分别执行 `git apply --check`，并按[手册中的验证要求](docs/ai/ai-collaboration-playbook.md#3-验证提交与推送)选择覆盖实际影响的构建。
- 清理菜单、contribution 或 import 前，反查整个文件及相关模块中的幸存引用，特别是 StatusBar、QuickAccess 与服务注册。
- Windows runner 中，多行 Node.js 脚本使用 heredoc/stdin。调用 `pnpm.cmd`、`npm.cmd` 或 `.bat` 时通过 `cmd.exe call` 或现有封装，避免 Windows 进程启动失败。

## 环境与常用命令

- 在 Windows 上使用 Git Bash 运行 `.sh` 脚本。PowerShell 中显式调用 Git for Windows 的 `bash.exe`，避免命中 WSL 存根。
- `*.sh` 和 `*.patch` 按 `.gitattributes` 使用 LF。VS Code 开发构建的 Node.js 版本以 `vscode/.nvmrc` 为准，发行 CI 以 `vscodium/.nvmrc` 为准。文档依赖安装使用根 `package.json` 固定的 pnpm 版本。
- `vscode/` 已应用本项目变更时，按[增量更新流程](docs/guide/index.md#修改后的增量更新)重放。重新准备前，先确认上游检出的未提交改动属于本次任务。

| 命令 | 用途 |
| --- | --- |
| `bash scripts/init.sh` | 按版本锁初始化上游源码与子模块 |
| `bash scripts/prepare.sh` | 叠加本地开发所需的补丁和品牌覆盖 |
| `bash scripts/update.sh` | 检查本地准备状态后重新应用变更 |
| `bash scripts/build.sh` | 通过 VSCodium 构建链构建 |
| `bash scripts/build.sh --assets` | 继续生成安装包和压缩包 |
| `bash scripts/release.sh` | 生成发布记录、创建 tag 并按发布流程推送 |
| `pnpm docs:dev` / `pnpm docs:build` | 预览 / 构建并验证文档站 |

## 指南维护

仓库级约束放在本文件，协作流程和领域细节各自在文档地图所列入口维护。修改架构、目录、命令、扩展契约、依赖或正式文档路径时，同步更新受影响的指南与链接。
