# VSCodemo

VSCodemo 是面向扩展开发与调试的 VS Code 宿主，包含 Ribbon 功能区、独立产品标识和 VSCodium 打包工具。

| 路径 | 内容 |
| --- | --- |
| `packages/vscode/` | VS Code 工作台源码、Ribbon 扩展点、测试、产品配置和品牌资源 |
| `packages/vscodium/` | VSCodium 构建与打包工具，仓库脚本位于其 `scripts/` 目录 |
| `packages/cloudsolve/` | CloudSolve 子模块，`apps/vscode` 随 VSCodemo 作为内置扩展分发 |
| `upstream.lock.json` | 两份上游源码的仓库、版本和原始提交 |
| `build-output/vscodium/` | 发行构建目录，安装包和压缩包位于其 `assets/` 子目录 |

## 本地开发

使用 `packages/vscode/.nvmrc` 对应的 Node.js 版本或同主版本的更新版本，以及根 `package.json` 指定的 pnpm 版本。

```bash
git submodule update --init --recursive
pnpm install --frozen-lockfile
pnpm dev:install
pnpm dev:watch
```

另开终端进入 `packages/vscode`，在 Windows 运行 `scripts\code.bat`，在 macOS 或 Linux 运行 `./scripts/code.sh`。修改宿主源码后由 watch 增量编译。启动后可直接使用内置的 CloudSolve，也可以从独立仓库启动其他扩展的 Extension Development Host。

## 测试与构建

```bash
pnpm test
pnpm docs:build
pnpm build:prepare
pnpm build
pnpm build:assets
```

根目录还提供 `pnpm dev:compile`、`pnpm dev:build-fast`、`pnpm dev:typecheck` 和 `pnpm test:browser`。Windows 上的打包与发布命令会调用 Git for Windows 的 Bash。工具链要求、Ribbon 测试入口和发布办法见[开发指南](docs/guide/index.md)。扩展声明示例见[Ribbon 贡献指南](docs/guide/ribbon-contribution.md)。
