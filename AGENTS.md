# AGENTS.md — VSCodemo AI 开发指南

协作流程及验证矩阵见 [AI 协作与交付手册](docs/ai/ai-collaboration-playbook.md)。用中文呈现进度、评审、提交主题和交付报告，保留代码标识符、命令、错误及第三方 API 名称。

评审指定 PR 时，默认将评审意见写入该 PR。发布方式见[评审输出与修复闭环](docs/ai/ai-collaboration-playbook.md#_4-2-输出与修复闭环)。

## 文档地图

| 入口 | 内容 |
| --- | --- |
| [开发与构建](docs/guide/index.md) | 安装、调试、构建、测试和升级 |
| [扩展贡献 Ribbon](docs/guide/ribbon-contribution.md) | 布局、贡献格式与扩展命令 |
| [实现记录](docs/implementation/index.md) | 源码位置、迁移记录和验证 |
| [发布记录](docs/changelog/index.md)与[版本锁](upstream.lock.json) | 发行与上游源码和语言包的版本 |
| [PR 门禁](.github/workflows/pr-gate.yml)、[PR 构建](.github/workflows/pr-build.yml)与[发行构建](.github/workflows/release-vscode.yml) | GitHub Actions 和 main 合入检查 |

## 代码和构建约束

- 在 `packages/vscode` 直接维护宿主源码、Ribbon 和 `product.json`。品牌资源在 `packages/vscode/resources/branding`，Windows 安装身份锁与安装器素材在 `packages/vscode/resources/win32`。优先使用公开扩展 API，其次是产品配置，再是最小的核心注入点。
- 在 `packages/vscodium` 维护构建和打包工具。`packages/vscodium/scripts/build.sh` 读取当前工作树源码，并在 `build-output/vscodium` 运行发行构建。维护修改后的源码及其 Git 提交。
- `packages/cloudsolve` 是 CloudSolve 子模块，记录应用源码的锁定提交。首次构建前递归初始化，并使用其独立的 pnpm workspace 构建 `171h.cloudsolve`。
- `packages/vscode-loc` 是锁定的语言包子模块。开发启动与发行构建从该目录生成内置扩展，升级宿主时同步核对语言包版本。
- `upstream.lock.json` 记录源码和内置语言包的上游基线。升级时检查继承的行为、直接维护的功能和 pnpm 依赖，并同步更新锁及发布记录。
- 调整 Ribbon 时检查 `contributes.ribbon`、命令参数和保存布局的兼容性。沿用上游命名、本地化、事件与资源释放规范。裁剪 contribution 或 import 前检查依赖闭包和幸存引用。
- Windows 通过 Git Bash 执行 `.sh`，在 PowerShell 中显式选择 Git for Windows 的 `bash.exe`。多行 Node.js 脚本通过 stdin 运行。执行 `.cmd` 或 `.bat` 时沿用 Windows 命令解释器封装。
- 使用根 `package.json` 指定的 pnpm 版本，以及 `packages/vscode/.nvmrc` 对应的 Node.js 版本。安装与构建命令见[开发指南](docs/guide/index.md)。

## 指南维护

架构、目录、命令、扩展契约或正式文档路径变化时，同步更新对应指南、导航与链接。
