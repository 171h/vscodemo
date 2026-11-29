#!/usr/bin/env bash

set -euo pipefail
mkdir -p assets
mv dist/*.AppImage* assets/
bash "$(dirname "${BASH_SOURCE[0]}")/../../../prepare_checksums.sh"
