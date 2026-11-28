# 开发指南

## 安装依赖并启动宿主

在仓库根目录运行以下命令。Windows 的 Bash 命令使用 Git for Windows 自带的 Git Bash。

```bash
pnpm install --frozen-lockfile
pnpm dev:install
pnpm dev:watch
```

Node.js 以 `packages/vscode/.nvmrc` 为准，pnpm 版本记录在根 `package.json`。可以用 `corepack enable` 启用 pnpm。Windows 的原生依赖需要 Visual Studio 2022 或 2026 的 C++ 工具链、Windows SDK 和 Python。Linux 需要 C/C++ 工具链、libsecret、X11 和 Kerberos 的开发库。打包 CLI 还需要 Rust。

根目录安装文档和仓库工具。 `pnpm dev:install` 通过各目录提交的 `pnpm-lock.yaml` 安装 VS Code、构建工具、扩展和远程宿主依赖。各目录保留自己的依赖树，以支持 Electron、构建 Node.js 和远程 Node.js 的编译目标。更新依赖后提交相应的 pnpm 锁文件。

在另一个终端进入 `packages/vscode`，然后启动宿主：

- Windows PowerShell 运行 `.\scripts\code.bat`。
- macOS 和 Linux 运行 `./scripts/code.sh`。

直接编辑 `packages/vscode` 并提交源码。watch 会增量编译。调试目标扩展由其自己的仓库启动，使用 VSCodemo 作为 Extension Development Host。声明格式见[扩展贡献 Ribbon](./ribbon-contribution.md)。

## 测试

`pnpm test` 运行仓库构建工具测试，`pnpm docs:build` 验证文档。编译宿主后，在 `packages/vscode` 使用 `scripts/test.sh` 或 `scripts\test.bat` 运行 Electron 测试。可用 `--runGlob '**/test/browser/parts/ribbon/*.test.js'` 选择 Ribbon 浏览器用例。开发宿主中的人工验证见[实现记录](../implementation/index.md)。 PR 构建会额外运行 Ribbon、问题反馈和原生策略的回归测试。

## 发行构建

```bash
bash scripts/build.sh --prepare-only
pnpm build
pnpm build:assets
```

脚本从当前工作树复制两份源码到 `build-output/vscodium`。 `--prepare-only` 可以检查准备结果。 `--skip-source` 按平台、版本和提交复用已有目录。重新打包已有编译产物时用 `--assets --skip-source --skip-build`。Windows 安装包需要 WiX Toolset 3 和 7-Zip，GitHub Actions 提供 CI 配置。

产品配置位于 `packages/vscode/product.json`。构建前会按 `packages/vscode/resources/win32/windows-identity.lock.json` 校验 Windows 安装身份，许可证从仓库根目录复制到发行目录。产品默认关闭自动更新。Windows x64 是当前 PR 和发行工作流启用的构建平台。发行流程见[发布记录](../changelog/index.md)及根目录的 `scripts/release.sh`。

## 更新上游

1. 从 `upstream.lock.json` 确定两份源码各自的旧版本，将对应上游的新旧版本下载到临时目录。
2. 在独立工作树核对上游改动，将更新合并到 `packages/vscode` 或 `packages/vscodium`。保留产品品牌、Ribbon、构建配置与兼容性逻辑，核对同一文件的新旧上游实现。
3. 更新相应的 pnpm 锁文件，并将新版本、上游提交与仓库地址写入 `upstream.lock.json`。同步补充[发布记录](../changelog/index.md)。
4. 验证安装、开发宿主、Ribbon 测试和发行打包。将上游更新、对应兼容改动和锁文件归入可追溯的中文 Conventional Commits。
