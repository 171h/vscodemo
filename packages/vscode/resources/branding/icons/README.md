# 产品图标原稿

从 workspace 根目录运行 `bash packages/vscode/resources/branding/icons/build_icons.sh` 可生成缺失的平台导出图。渲染需要 ImageMagick、librsvg、icnsutils 和 icoutils。默认把稳定版资源输出到 `packages/vscode/resources` 及工作台素材目录，`OUTPUT_ROOT` 可指定独立输出目录。MSI 安装器图片位于 `resources/win32/msi`。

## Files

| filename                  | color  | width | border |
| ------------------------- | ------ | ----- | ------ |
| `codium_clt.svg`          | light  |       |        |
| `codium_cnl.svg`          | normal |       |        |
| `codium_cnl_w80_b8.svg`   | normal | 80%   | 8pt    |
| `codium_cnl_w100_b05.svg` | normal | 100%  | 0.5pt  |
