# VSCodemo 产品资源

产品配置在宿主根目录的 [product.json](../../product.json)。它定义 VSCodemo 的品牌、数据目录、URL protocol 和安装身份。

- [图标原稿](icons/README.md)用于生成平台图标，安装器位图位于 [Windows MSI 资源目录](../win32/msi/)。
- [Windows 安装身份锁](../win32/windows-identity.lock.json)记录已发布的 AppId、CLSID、AppUserModelId 和 MSI UpgradeCode。发行构建会校验锁与 `product.json` 一致。
- [附加公告](announcements-extra.json)由欢迎页从仓库的 `main` 分支读取。
