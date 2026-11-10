#!/usr/bin/env bash
set -euo pipefail
python3 -m unittest discover -s scripts/tests -p 'test_local_gate*.py'

SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)
ROOT_DIR=$(cd -- "$SCRIPT_DIR/.." >/dev/null 2>&1 && pwd)
cd "$ROOT_DIR"

echo "[INFO] checking repository diff and Go formatting"
git diff --check
git diff-tree --check --root -r --no-commit-id HEAD
test -z "$(gofmt -l $(git ls-files '*.go'))"

echo "[INFO] checking shell, JavaScript, and Python syntax"
for script in scripts/*.sh scripts/okf/*.sh .githooks/pre-commit .githooks/pre-push; do
  bash -n "$script"
done
for script in scripts/*.mjs; do
  node --check "$script"
done
python3 -c 'from pathlib import Path; [compile(Path(name).read_text(encoding="utf-8"), name, "exec") for name in ("scripts/safe_extract_tar.py", "scripts/extract_desktop_runtime.py")]'

echo "[INFO] checking bounded cloud policy and committed knowledge artifacts"
node --test scripts/quick_ci_policy.test.mjs scripts/actionlint_runner_policy.test.mjs scripts/check_go_version_consistency.test.mjs scripts/floeterm_native_build_contract.test.mjs scripts/node_toolchain_contract.test.mjs
node --test scripts/desktop_test_session_policy.test.mjs scripts/desktop_test_session.test.mjs
node --test scripts/dev_desktop_build_proxy.test.mjs
node --test scripts/desktop_access_signing.test.mjs
node --test scripts/computer_webtop_cleanup.test.mjs scripts/computer_webtop_acceptance.test.mjs scripts/qualification_response_stream.test.mjs
node --test scripts/interaction_continuity_policy.test.mjs
node --test scripts/flower_thread_switch_contract.test.mjs
node --test scripts/check_staged_viewer_assets.test.mjs
node --test scripts/check_floeterm_dependency_consistency.test.mjs
node --test scripts/desktop_package_policy.test.mjs scripts/stage_computer_package.test.mjs
node --test scripts/install_bootstrap_contract.test.mjs scripts/security_scan_boundaries.test.mjs scripts/security_dependency_contract.test.mjs
node scripts/check_floeterm_dependency_consistency.mjs
node --test scripts/ui_package_install.test.mjs scripts/run_parallel_builds.test.mjs scripts/dev_desktop_build_cache.test.mjs scripts/redevplugin_build_cache.test.mjs scripts/dev_desktop_gateways.test.mjs internal/envapp/ui_src/scripts/buildEnvApp.node-test.mjs
./scripts/ui_package_common_node_test.sh
node scripts/check_go_version_consistency.mjs
node scripts/check_managed_service_catalog_boundary.mjs
node scripts/check_storage_ownership.mjs
node scripts/check_unified_settings.mjs
python3 -m unittest discover -s scripts/tests -p test_storage_relocation.py
python3 scripts/check_flower_storage_compatibility.py
python3 scripts/model-catalog/test_generate.py
python3 scripts/model-catalog/generate.py --check
node --test scripts/check_readme_localizations.test.mjs
node scripts/check_readme_localizations.mjs
./scripts/okf/check_source_integrity.sh
./scripts/build_okf_bundle.sh --verify-only

echo "[INFO] quick CI passed"
