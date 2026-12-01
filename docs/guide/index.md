# 开发指南

## 安装依赖并启动宿主

在仓库根目录运行以下命令。Windows 的 Bash 命令使用 Git for Windows 自带的 Git Bash。

```bash
git submodule update --init --recursive
pnpm install --frozen-lockfile
pnpm dev:install
pnpm dev:start
```

Node.js 以 `packages/vscode/.nvmrc` 为准，pnpm 版本记录在根 `package.json`。可以用 `corepack enable` 启用 pnpm。Windows 的原生依赖需要 Visual Studio 2022 或 2026 的 C++ 工具链、Windows SDK 和 Python。Linux 需要 C/C++ 工具链、libsecret、X11 和 Kerberos 的开发库。打包 CLI 还需要 Rust。

根目录安装文档和仓库工具。 `pnpm dev:install` 通过各目录提交的 `pnpm-lock.yaml` 安装 VS Code、构建工具、扩展和远程宿主依赖。各目录保留自己的依赖树，以支持 Electron、构建 Node.js 和远程 Node.js 的编译目标。更新依赖后提交相应的 pnpm 锁文件。

`pnpm dev:start` 启动桌面开发宿主，首次启动时会准备 Electron 和编译产物，跳过 Playwright 的测试浏览器下载。运行 `pnpm test:browser` 时会按需安装测试浏览器。需要增量编译时，在另一个终端运行 `pnpm dev:watch`。直接编辑 `packages/vscode` 并提交源码。独立开发的扩展可从各自仓库启动，使用 VSCodemo 作为 Extension Development Host。声明格式见[扩展贡献 Ribbon](./ribbon-contribution.md)。

首次下载 Electron 时，命令会优先使用 `HTTPS_PROXY` 或 `HTTP_PROXY`。Windows 未设置这些变量时会读取系统代理，`NO_PROXY` 仍可指定直连地址。也可通过 `ELECTRON_MIRROR` 使用提供相同发布文件的镜像，构建会校验仓库锁定的 SHA-256 值。

默认配色为 2026 浅色。自定义标题栏右侧的主题按钮可切换 2026 浅色、2026 深色或跟随系统。跟随系统沿用设置中配置的首选浅色和深色主题。

## 客户端宿主的内置扩展

CloudSolve 随桌面宿主加载，扩展 ID 为 `171h.cloudsolve`。构建读取 `packages/cloudsolve/apps/vscode`，用子模块锁定的 pnpm workspace 构建并打包扩展。启动后可打开 `.vsys` 文件使用 CloudSolve。

扩展目录保留主题与图标、Markdown 编辑和预览（含公式和 Mermaid）、JSON/JSONC 校验与配置编辑，以及日志、差异和搜索结果显示。HTML、CSS、JavaScript、TypeScript 和 XML 保留语法定义，供 Markdown 和 VS Code API 测试使用。扩展开发宿主调试使用随产品声明的 JavaScript 调试器。

发行版和桌面开发宿主都预装 `packages/vscode-loc` 中与宿主版本匹配的 14 个语言包，默认使用简体中文（`zh-CN`）。通过命令面板的 `Configure Display Language` 选择其他语言并重启。启动参数 `--locale` 优先于已保存的显示语言设置。开发时可运行 `pnpm dev:start --locale=en`，Windows 快捷方式可在「目标」的可执行文件路径后添加 `--locale=en`。语言参数在启动应用进程时生效，同一用户数据目录已打开时需要先退出应用。内置语言可离线使用，用户安装的同语种语言包优先。API 测试扩展和远程测试解析器保留在源码树，供测试运行器使用。客户端宿主内置 GitHub 认证扩展，供扩展请求 GitHub 会话或作为自有认证的开发基础。默认聊天登录保持停用。

CloudSolve 和图标仓库都需要读取权限。修改子模块中的源码后，可在仓库根目录运行 `pnpm -C packages/vscode run gulp build-cloudsolve-extension` 重新打包，然后重载宿主。CloudSolve 扩展清单默认使用简体中文（`package.nls.json`），英文文案位于 `package.nls.en.json`。升级时检出目标提交，在父仓库提交 `packages/cloudsolve` 的 gitlink 变更。

## 账号认证

宿主处理账户菜单和会话访问授权，认证扩展通过 `vscode.authentication.registerAuthenticationProvider` 提供登录、查询和退出会话，其他扩展通过 `vscode.authentication.getSession` 请求会话。

GitHub 认证扩展源码位于 `packages/vscode/extensions/github-authentication`。在 `src/extension.ts` 注册认证提供者，`src/github.ts` 管理会话，`src/flows.ts` 和 `src/githubServer.ts` 处理现有 OAuth 流程和服务端请求。接入自有服务时，可从这些文件拆出对应实现，并为自有提供者设置独立的 ID。

开发时可在根目录运行 `pnpm dev:gulp compile-extension:github-authentication`，并通过 `pnpm test:extension -l github-authentication` 执行扩展宿主测试。

## 根目录命令

| 场景 | 命令 |
| --- | --- |
| 启动、安装与监听 | `pnpm dev:start`、`pnpm dev:install`、`pnpm dev:watch`、`pnpm dev:watch-transpile`、`pnpm dev:watch-extensions`、`pnpm dev:watch-web` |
| 编译与检查 | `pnpm dev:compile`、`pnpm dev:build-fast`、`pnpm dev:build-extensions`、`pnpm dev:transpile`、`pnpm dev:typecheck`、`pnpm dev:compile-web` |
| 构建工具 | `pnpm dev:electron`、`pnpm dev:gulp <任务>` |
| 构建 | `pnpm build`、`pnpm build:prepare`、`pnpm build:assets` |
| 测试 | `pnpm test`、`pnpm test:installer`、`pnpm test:node`、`pnpm test:browser`、`pnpm test:browser-no-install`、`pnpm test:extension`、`pnpm test:build-scripts`、`pnpm test:smoke` |
| 静态检查 | `pnpm check:eslint`、`pnpm check:stylelint`、`pnpm check:hygiene` |
| 发布 | `pnpm release` |
| 文档 | `pnpm docs:dev`、`pnpm docs:build`、`pnpm docs:preview` |

参数会转发到工作区脚本，例如 `pnpm test:browser-no-install --browser chromium --runGlob '**/ribbonPart.test.js'`。

## 测试

`pnpm test` 运行仓库构建工具测试，`pnpm docs:build` 验证文档。编译宿主后，在 `packages/vscode` 使用 `scripts/test.sh` 或 `scripts\test.bat` 运行 Electron 测试。可用 `--runGlob '**/test/browser/parts/ribbon/*.test.js'` 选择 Ribbon 浏览器用例。开发宿主中的人工验证见[实现记录](../implementation/index.md)。

在 Windows 上，生成安装包后运行 `pnpm test:installer`，即可打开安装向导并手动检查各页面。命令从本工作树的发行目录和 Inno Setup 构建目录中查找与当前 Node.js 架构匹配的安装包，优先选择当前用户安装包。也可以指定其他位置的安装包，例如 `pnpm test:installer "D:/安装包/VSCodemoSetup-x64.exe"`。命令会等待向导关闭，并显示非零退出码。

## 持续集成

[PR Gate](../../.github/workflows/pr-gate.yml) 在指向 `main` 的 PR、合并队列和推送至 `main` 时运行。并行作业覆盖以下检查。

| 检查 | 范围 |
| --- | --- |
| 工作流与 Shell 语法 | GitHub Actions 工作流和 VSCodium 打包脚本 |
| 工作区 | Linux 和 Windows 构建工具测试及文档构建 |
| 宿主 | 客户端与构建脚本类型、构建脚本测试、扩展 API 声明、Ribbon 样式 |
| Node.js | Linux、Windows 和 macOS 的宿主策略测试，包括原生策略、文件策略和托管设置 |
| 浏览器 | Linux Chromium 和 WebKit 的 Ribbon 与问题反馈回归测试 |
| 桌面与 CLI 产物 | 本仓库分支的 PR 和合并队列构建 Windows、macOS、Linux 各自的 x64 和 ARM64 产物 |

GitHub 将同一次推送的检查关联到最新提交。查看失败时，可从汇总检查 `VSCodemo PR Gate` 定位到对应作业。合并条件、外部贡献和手动构建见 [AI 协作与交付手册](../ai/ai-collaboration-playbook.md#_3-1-按改动范围验证)。

平台作业会验证并上传桌面归档、独立 CLI 归档及其 SHA-256 校验文件。六个目标均从归档运行独立 CLI，并解包桌面应用验证工作台可以启动。Windows ARM64 在 Windows x64 上交叉构建，再到原生 ARM64 runner 执行冒烟测试。其余五个目标还在构建 runner 上运行宿主策略、Ribbon 和问题反馈回归测试。Alpine、AppImage 和其他 Linux 架构由发行工作流验证。

## 发行构建

```bash
pnpm build:prepare
pnpm build
pnpm build:assets
```

脚本将 VS Code、VSCodium、CloudSolve（含递归子模块）和 vscode-loc 的受 Git 管理的文件暂存到 `build-output/vscodium`。暂存目录在构建时生成 CloudSolve 扩展。 `--prepare-only` 可以检查准备结果。 `--skip-source` 校验平台、版本、提交和所有参与暂存的源码内容，再复用已有目录。重新打包已有编译产物时用 `pnpm build:assets --skip-source --skip-build`。Windows 安装包需要 WiX Toolset 3 和 7-Zip，GitHub Actions 递归检出子模块。仓库 Secret `VSCODEMO_SUBMODULES_READ_TOKEN` 需要对 VSCodemo、CloudSolve 和其图标仓库有 Contents 读取权限。

产品配置位于 `packages/vscode/product.json`。构建前会按 `packages/vscode/resources/win32/windows-identity.lock.json` 校验 Windows 安装身份，许可证从仓库根目录复制到发行目录。产品默认关闭自动更新。`pnpm release` 推送发布 tag 后，由发行工作流生成以下资产。

| 平台 | 目标 |
| --- | --- |
| Windows | x64、ARM64 桌面和 CLI，x64 另有 MSI 与远程宿主 |
| macOS | x64、ARM64 桌面、CLI 和远程宿主 |
| Linux | x64、ARM64、PPC64LE、RISC-V 64 和 LoongArch 64 桌面；另有 ARMHF 和 s390x 远程宿主 |
| Alpine | x64、ARM64 远程宿主和 Web 宿主 |

Windows EXE 安装器在「选择目标位置」页提供当前用户和所有用户两种范围。选择范围时路径框会立即更新。单击「下一步」后，安装器按所选范围重新打开该页，为所有用户安装需要管理员权限。自动部署可用 `/CURRENTUSER` 或 `/ALLUSERS` 指定范围。「选择附加任务」页将文件类型复选框横向排列，宽度不足时换行。当前支持 CloudSolve 工程文件 `.vsys` 和 Markdown 文件 `.md`。添加文件类型时，编辑 `packages/vscode/build/win32/file-associations/types.iss`，每行指定任务 ID、扩展名、类型名称和图标。静默安装可通过 `/TASKS="associatewithfiles\ext_vsys"` 仅选中该类型，或通过 `/TASKS="*associatewithfiles"` 选中全部支持类型。

发行任务还生成 x64、ARM64 的 AppImage 和源代码归档。发布前检查锁定版 VSCodium 的 60 个 GitHub Release 资产及 120 个校验文件。发行流程见[发布记录](../changelog/index.md)。

Linux 远程宿主和 Web 宿主按目标工具链校验兼容性。ARMHF、PPC64LE 和 s390x 发行包要求 glibc 2.31、GLIBCXX 3.4.28 或更高版本。RISC-V 64 要求 glibc 2.35、GLIBCXX 3.4.30 或更高版本。LoongArch 64 要求 glibc 2.38、GLIBCXX 3.4.30 或更高版本。

Alpine ARM64 的原生依赖和随包分发的 Node.js 使用同一个 Alpine 3.23 构建镜像。

## 更新上游

1. 从 `upstream.lock.json` 确定两份源码及语言包的旧版本，将对应上游的新旧版本下载到临时目录。
2. 在独立工作树核对上游改动，将更新合并到 `packages/vscode` 或 `packages/vscodium`。保留产品品牌、Ribbon、构建配置与兼容性逻辑，核对同一文件的新旧上游实现。
3. 检出与新宿主版本匹配的 vscode-loc 提交。更新相应的 pnpm 锁文件，并将新版本、上游提交与仓库地址写入 `upstream.lock.json`。同步补充[发布记录](../changelog/index.md)。
4. 验证安装、开发宿主、Ribbon 测试和发行打包。将上游更新、对应兼容改动和锁文件归入可追溯的中文 Conventional Commits。
