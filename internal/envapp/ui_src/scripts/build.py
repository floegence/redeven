#!/usr/bin/env python3
"""Serialize the complete Env App asset build within one checkout."""

import fcntl
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys


def check_types():
    cache = Path("node_modules/.cache/redeven-envapp.tsbuildinfo")
    seal = cache.with_suffix(".sha256")
    if (os.environ.get("REDEVEN_DEV_FORCE_BUILD") == "1" or not cache.is_file()
            or cache.is_symlink() or not seal.is_file() or seal.is_symlink()
            or seal.read_bytes() != hashlib.sha256(cache.read_bytes()).hexdigest().encode()):
        cache.unlink(missing_ok=True)
    seal.unlink(missing_ok=True)
    result = subprocess.run(["tsc", "-p", "tsconfig.json", "--incremental", "--tsBuildInfoFile", str(cache)])
    if result.returncode == 0 and cache.is_file():
        seal.write_text(hashlib.sha256(cache.read_bytes()).hexdigest())
    return result.returncode


def main():
    package_root = Path(__file__).resolve().parent.parent
    os.chdir(package_root)
    if sys.argv[1:] == ["--check-types"]:
        sys.exit(check_types())
    lock_path = package_root / "node_modules/.cache/redeven-envapp-build.lock"
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    descriptor = os.open(lock_path, os.O_CREAT | os.O_RDWR, 0o600)
    try:
        fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print("Waiting for the current Env App asset build to finish...", flush=True)
        fcntl.flock(descriptor, fcntl.LOCK_EX)

    # The shell and its children retain the kernel lock until they exit, including
    # failures or signals. Never unlink the lock file while another builder waits.
    os.set_inheritable(descriptor, True)
    cache = package_root / "node_modules/.vite"
    if cache.exists():
        shutil.rmtree(cache)
    if os.environ.get("REDEVEN_ASSET_BUILD_PROFILE") == "development":
        # tsconfig.noEmit makes checking independent of Vite's output. Keep the
        # checkout lock in the supervisor until both finish or are canceled.
        scripts = package_root.parents[2] / "scripts"
        emit = "node scripts/buildWorkerModels.mjs && vite build && vite build --config vite.plugin-flower.config.ts && node scripts/checkInitialBuildBudget.mjs && node scripts/precompressAssets.mjs"
        assets = ["sh", "-ec", emit]
        if sys.argv[1:2] == ["--with-runtime"]:
            assets = [str(scripts / "build_assets.sh"), "--locked-embeds", emit, *sys.argv[2:]]
        runner = scripts / "run_parallel_builds.mjs"
        os.execvp("node", ["node", str(runner),
                  "--task", "Types", "sh", "-ec",
                  "node scripts/buildHostApplicationAppearance.mjs --check && exec python3 scripts/build.py --check-types",
                  "--task", "Assets", *assets])
    os.execvp("sh", ["sh", "-ec", (
        "node scripts/buildHostApplicationAppearance.mjs --check "
        "&& tsc -p tsconfig.json && node scripts/buildWorkerModels.mjs && vite build && vite build --config vite.plugin-flower.config.ts "
        "&& node scripts/checkInitialBuildBudget.mjs "
        "&& node scripts/precompressAssets.mjs"
    )])


if __name__ == "__main__":
    main()
