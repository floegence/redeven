#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
image="node:$(<"$root/.node-version")-bookworm"
exec docker run --rm --pull=never --network=none --read-only --cap-drop=ALL \
  --security-opt=no-new-privileges --user=65534:65534 \
  --tmpfs /fixtures:rw,noexec,nosuid,nodev,mode=1777 --env TMPDIR=/fixtures \
  --mount "type=bind,src=$root/scripts/prune_dev_desktop_bundles.mjs,dst=/suite/prune_dev_desktop_bundles.mjs,readonly" \
  --mount "type=bind,src=$root/scripts/prune_dev_desktop_bundles.test.mjs,dst=/suite/prune_dev_desktop_bundles.test.mjs,readonly" \
  "$image" node --test /suite/prune_dev_desktop_bundles.test.mjs
