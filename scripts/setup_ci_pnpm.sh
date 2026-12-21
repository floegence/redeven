#!/usr/bin/env bash
set -euo pipefail

# Only provision global shims on disposable runners. Local launchers use a private cache.
ROOT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
source "$ROOT_DIR/scripts/ui_package_common.sh"
version=$(ui_pkg_corepack_version)
npm install --global "corepack@$version" --no-audit --no-fund --no-update-notifier
corepack enable pnpm
