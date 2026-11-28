#!/usr/bin/env bash
# 准备独立的发行构建目录。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT"
SCRIPTS="$ROOT/packages/vscodium/scripts"
STAGE="$ROOT/build-output/vscodium"
BUILD_ASSETS="${VSCODEMO_BUILD_ASSETS:-no}"
REUSE_SOURCE="${SKIP_SOURCE:-no}"
SKIP_BUILD="${SKIP_BUILD:-no}"
PREPARE_ONLY=no

while [[ $# -gt 0 ]]; do
  case "$1" in
    -p|--assets) BUILD_ASSETS=yes ;;
    -s|--skip-source) REUSE_SOURCE=yes ;;
    -o|--skip-build) SKIP_BUILD=yes ;;
    --prepare-only) PREPARE_ONLY=yes ;;
    -h|--help)
      echo "用法: pnpm build [--assets] [--prepare-only] [--skip-source] [--skip-build]"
      exit 0 ;;
    *) echo "未知选项: $1" >&2; exit 2 ;;
  esac
  shift
done

if [[ "${SKIP_ASSETS:-yes}" == "no" ]]; then
  BUILD_ASSETS=yes
fi
if [[ "$SKIP_BUILD" == yes && "$BUILD_ASSETS" == yes && "$REUSE_SOURCE" != yes ]]; then
  echo "--skip-build --assets 需要同时指定 --skip-source，以复用已有构建产物" >&2
  exit 2
fi

case "$(uname -s)" in
  Darwin) host_os=osx ;;
  MINGW*|MSYS*|CYGWIN*) host_os=windows ;;
  Linux) host_os=linux ;;
  *) echo "不支持的构建平台" >&2; exit 2 ;;
esac
case "$(uname -m)" in
  x86_64) host_arch=x64 ;;
  aarch64|arm64) host_arch=arm64 ;;
  loongarch64) host_arch=loong64 ;;
  *) host_arch="$(uname -m)" ;;
esac

export VSCODE_QUALITY="${VSCODE_QUALITY:-stable}"
if [[ "$VSCODE_QUALITY" != stable ]]; then
  echo "本仓库的发行源码固定为 stable" >&2
  exit 2
fi
export OS_NAME="${OS_NAME:-$host_os}"
export VSCODE_ARCH="${VSCODE_ARCH:-$host_arch}"
export APP_NAME="${APP_NAME:-VSCodemo}"
export APP_DISPLAY_NAME="${APP_DISPLAY_NAME:-$(node -p "require('./packages/vscode/product.json').nameLong")}"
export BINARY_NAME="${BINARY_NAME:-vscodemo}"
export ORG_NAME="${ORG_NAME:-VSCodemo}"
export ASSETS_REPOSITORY="${ASSETS_REPOSITORY:-${GITHUB_REPOSITORY:-171h/vscodemo}}"
export GH_REPO_PATH="${GH_REPO_PATH:-$ASSETS_REPOSITORY}"
export RELEASE_VERSION="${RELEASE_VERSION:-$(node -p "require('./upstream.lock.json').vscodium.release")}"
export BUILD_SOURCEVERSION="${BUILD_SOURCEVERSION:-$(git rev-parse HEAD)}"
export BUILD_SOURCEVERSION_DATE="${BUILD_SOURCEVERSION_DATE:-$(git log -1 --format=%cI HEAD)}"
export MS_TAG="$(node -p "require('./upstream.lock.json').vscode.tag")"
export MS_COMMIT="$(node -p "require('./upstream.lock.json').vscode.commit")"
export SHOULD_BUILD=yes
export CI_BUILD="${CI_BUILD:-no}"
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=8192}"
export ELECTRON_SKIP_BINARY_DOWNLOAD=1
export PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

identity_lock="packages/vscode/resources/win32/windows-identity.lock.json"
node "$SCRIPTS/lib/validate-windows-product-identity.mjs" packages/vscode/product.json "$identity_lock"
registered_msi="$(node -p "require('./$identity_lock').win32MsiUpgradeCode")"
if [[ -n "${MSI_PRODUCT_UPGRADE_CODE:-}" && "$MSI_PRODUCT_UPGRADE_CODE" != "$registered_msi" ]]; then
  echo "MSI_PRODUCT_UPGRADE_CODE 必须匹配已登记的安装身份" >&2
  exit 2
fi
export MSI_PRODUCT_UPGRADE_CODE="$registered_msi"
if [[ "$OS_NAME" == windows ]]; then
  if [[ "$VSCODE_ARCH" == arm64 ]]; then
    export SHOULD_BUILD_REH=no SHOULD_BUILD_REH_WEB=no
  fi
  export WINDOWS_PRODUCT_VERSION="$(node "$SCRIPTS/lib/resolve-windows-product-version.mjs" "$RELEASE_VERSION")"
fi

mkdir -p "$ROOT/build-output"
LOCK="$ROOT/build-output/.vscodium-build"
if ! mkdir "$LOCK"; then
  echo "构建目录正在使用: $LOCK" >&2
  exit 1
fi
trap 'rmdir "$LOCK"' EXIT

node "$SCRIPTS/lib/stage-release.mjs" "$REUSE_SOURCE"
if [[ "$PREPARE_ONLY" == yes ]]; then
  echo "已准备发行源码: $STAGE/vscode"
  exit 0
fi

if [[ "$SKIP_BUILD" != yes ]]; then
  (cd "$STAGE" && bash build.sh)
fi
if [[ "$BUILD_ASSETS" == yes ]]; then
  (cd "$STAGE" && bash prepare_assets.sh && bash prepare_checksums.sh)
  echo "发行产物: $STAGE/assets"
fi
