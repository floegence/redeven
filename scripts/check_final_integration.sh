#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)
ROOT_DIR=$(cd -- "$SCRIPT_DIR/.." >/dev/null 2>&1 && pwd)

usage() {
  cat <<'USAGE'
Usage: ./scripts/check_final_integration.sh --base <commit> --tip <commit>
       ./scripts/check_final_integration.sh --base <commit> --tip <commit> --force

Runs the bounded main gate for one exact rebased commit. The pre-push hook
supplies the remote main commit as --base and the local main tip as --tip.
USAGE
}

base=""
tip=""
group=""
force=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --group)
      group="${2:?group required}"
      shift 2
      ;;
    --force)
      force=1
      shift
      ;;
    --base)
      [ "$#" -ge 2 ] || { usage >&2; exit 2; }
      base="$2"
      shift 2
      ;;
    --tip)
      [ "$#" -ge 2 ] || { usage >&2; exit 2; }
      tip="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      usage >&2
      exit 2
      ;;
  esac
done

if [[ -n "$group" ]]; then
  [[ "${LOCAL_GATE_ACTIVE:-}" == 1 ]] || { echo '[ERROR] select groups through scripts/local_gate.py' >&2; exit 2; }
  base="${LOCAL_GATE_BASE:-}"
  case "$group" in source|dependencies|releases|workbench|runtime|desktop-preload|hygiene) ;; *) echo '[ERROR] unknown integration group' >&2; exit 2 ;; esac
  tip="$(git -C "$ROOT_DIR" rev-parse HEAD)"
else
  [ -n "$base" ] && [ -n "$tip" ] || { usage >&2; exit 2; }
  cd "$ROOT_DIR"
  gate_args=(--profile full --mode committed --base "$base" --tip "$tip")
  if [[ "$force" == 1 ]]; then gate_args+=(--force); fi
  exec python3 scripts/local_gate.py "${gate_args[@]}"
fi

cd "$ROOT_DIR"
source "$SCRIPT_DIR/ui_package_common.sh"
if [[ -n "$base" ]]; then base="$(git rev-parse --verify "${base}^{commit}")"; fi
tip="$(git rev-parse --verify "${tip}^{commit}")"
head_oid="$(git rev-parse HEAD)"

if [ "$head_oid" != "$tip" ]; then
  echo "[ERROR] final integration gate tip does not match HEAD" >&2
  exit 1
fi
if [[ -n "$base" ]] && ! git merge-base --is-ancestor "$base" "$tip"; then
  echo "[ERROR] final integration gate tip is not based on the supplied main commit" >&2
  exit 1
fi
if [ -n "$(git status --porcelain)" ]; then
  echo "[ERROR] final integration gate requires a clean worktree" >&2
  exit 1
fi

# Git exports repository-local variables to hooks. Once the exact main tip and
# worktree are verified, let every nested Git command discover its own repo.
while IFS= read -r variable; do
  unset "$variable"
done < <(git rev-parse --local-env-vars)

run_step() {
  local title="$1"
  shift
  echo "[INFO] ${title}"
  "$@"
}

check_go_formatting() {
  local unformatted
  unformatted="$(gofmt -l $(git ls-files '*.go'))"
  if [ -n "$unformatted" ]; then
    echo "[ERROR] gofmt is required for:" >&2
    printf '%s\n' "$unformatted" >&2
    return 1
  fi
}

check_shell_syntax() {
  sh -n scripts/installer_bootstrap.sh.in
  bash -n scripts/build_installer_binary.sh
  sh -n scripts/generate_release_notes.sh
  bash -n scripts/test_generate_release_notes.sh
  bash -n scripts/lint_ui.sh
  bash -n scripts/build_desktop_bundled_runtime.sh
  bash -n scripts/build_desktop_bundled_agent.sh
  bash -n scripts/check_desktop.sh
  bash -n scripts/check_desktop_electron_test_runtime.sh
  bash -n scripts/check_docker_runtime_e2e.sh
  bash -n scripts/smoke_desktop_plugins.sh
  bash -n scripts/check_final_integration.sh
  bash -n scripts/check_computer_execution.sh
  bash -n scripts/check_computer_private_desktop.sh
  bash -n scripts/check_macos_computer_background.sh
  bash -n scripts/integrate_service_template_update.sh
  bash -n scripts/prepare_service_template_update.sh
  bash -n scripts/check_quick_ci.sh
  bash -n scripts/check_renderer_e2e.sh
  bash -n scripts/check_ui_tests.sh
  bash -n scripts/check_gateway_protocol_contract.sh
  bash -n scripts/check_floret_dependency_boundary.sh
  bash -n scripts/check_redevplugin_dependency_boundary.sh
  bash -n scripts/check_redevplugin_release_artifacts.sh
  bash -n scripts/check_redevplugin_consumption_gate.sh
  bash -n scripts/check_desktop_redevplugin_package.sh
  bash -n scripts/link_redevplugin_runtime_static_pie.sh
  bash -n scripts/prepare_redevplugin_rust_toolchain.sh
  bash -n scripts/stage_redevplugin_release_artifacts.sh
  bash -n scripts/check_plugin_integration.sh
  bash -n scripts/check_runtime_compatibility_contract.sh
  bash -n scripts/check_flower_live_protocol.sh
  bash -n scripts/check_flower_ui.sh
  bash -n scripts/okf/check_content_quality.sh
  bash -n scripts/ui_package_common.sh
  bash -n scripts/open_source_hygiene_check.sh
  bash -n scripts/install_git_hooks.sh
  bash -n scripts/test_git_hooks.sh
  bash -n .githooks/pre-commit
  bash -n .githooks/pre-push
}

check_github_workflows() {
  local actionlint_bin
  actionlint_bin="$(command -v actionlint || true)"
  if [ -z "$actionlint_bin" ] || ! "$actionlint_bin" -version 2>/dev/null | grep -Eq '^1\.7\.10([[:space:]]|$)'; then
    env GOWORK=off go install github.com/rhysd/actionlint/cmd/actionlint@v1.7.10
    actionlint_bin="$(go env GOPATH)/bin/actionlint"
  fi
  "$actionlint_bin" .github/workflows/*.yml
}

check_focused_changed_tests() {
  node "$ROOT_DIR/scripts/check_interaction_continuity.mjs" --base "$base" --tip "$tip"
  local changed
  changed="$(git diff --name-only "${base}...${tip}")"
  if grep -Eq '^(cmd/(redeven-center|center-contracts)/|internal/(environmentcenter|envcenter_web|webbinding|webconnector)/|desktop/src/envcenter/|desktop/tests/envCenterContract|scripts/check_center)' <<< "$changed"; then
    "$ROOT_DIR/scripts/check_center.sh" --contracts-only
  fi
  if grep -q '^desktop/' <<< "$changed"; then
    (
      cd "$ROOT_DIR/desktop"
      node --test scripts/build-main.test.mjs scripts/package-size.test.mjs
      ui_pkg_run_pnpm exec vitest run \
        src/main/mainRouting.test.ts \
        src/main/runtimeSessionLifecycle.test.ts \
        src/main/sessionRestartDocument.test.ts \
        src/preload/sessionRestart.test.ts
    )
  fi
  if grep -q '^internal/envapp/ui_src/' <<< "$changed"; then
    (
      cd "$ROOT_DIR/internal/envapp/ui_src"
      node --test \
        scripts/terminalCarrierRunnerPolicy.node-test.mjs \
        scripts/terminalCarrierThreshold.node-test.mjs
      ./node_modules/.bin/vitest run --environment=node \
        src/ui/services/sessionRestart.test.ts
    )
  fi
}

if [[ "$group" == source ]]; then
run_step "checking final rebased diff" git diff --check "${base}...${tip}"
run_step "checking Go formatting" check_go_formatting
run_step "checking shell syntax" check_shell_syntax
run_step "checking bounded CI source policy" node --test scripts/quick_ci_policy.test.mjs
run_step "testing Desktop qualification lifecycle" node --test scripts/desktop_test_session_policy.test.mjs scripts/desktop_test_session.test.mjs
run_step "linting GitHub Actions workflows" check_github_workflows
run_step "checking Go toolchain consistency" node scripts/check_go_version_consistency.mjs
run_step "checking Managed Service catalog boundary" node scripts/check_managed_service_catalog_boundary.mjs
run_step "checking unified Settings ownership" node scripts/check_unified_settings.mjs
run_step "testing published catalog dependency and main publication" node --test scripts/update_service_template_dependency.test.mjs scripts/service_template_publication.test.mjs
run_step "testing README localization contract" node --test scripts/check_readme_localizations.test.mjs
run_step "testing JavaScript lock inventory" node --test scripts/javascript_lock_inventory.test.mjs
run_step "checking synchronized README localizations" node scripts/check_readme_localizations.mjs
run_step "testing Git hook contracts" ./scripts/test_git_hooks.sh
fi
if [[ "$group" == dependencies ]]; then
run_step "testing Desktop Electron runtime cache" node --test scripts/desktop_test_electron.test.mjs
run_step "testing Desktop Electron header installation" node --test scripts/desktop_node_headers.test.mjs
run_step "testing third-party notice metadata" node --test scripts/generate_third_party_notices.test.mjs
run_step "checking third-party notices" env GOWORK=off node scripts/generate_third_party_notices.mjs --check
run_step "testing Floeterm dependency consistency" node --test scripts/check_floeterm_dependency_consistency.test.mjs
run_step "checking Floeterm dependency consistency" node scripts/check_floeterm_dependency_consistency.mjs
run_step "testing native Runtime build and relink contracts" node --test scripts/floeterm_native_build_contract.test.mjs scripts/build_runtime_binary.test.mjs scripts/collect_runtime_relink.test.mjs
run_step "testing release note generation" ./scripts/test_generate_release_notes.sh
run_step "checking Runtime compatibility source" ./scripts/check_runtime_compatibility_contract.sh --source-only
run_step "checking ReDevPlugin dependency boundary" ./scripts/check_redevplugin_dependency_boundary.sh --ci
fi
if [[ "$group" == releases ]]; then
run_step "testing controlled release archive extraction" ./scripts/safe_extract_tar.py --self-test
run_step "testing controlled Desktop runtime extraction" ./scripts/extract_desktop_runtime.py --self-test
run_step "testing development build reuse" node --test scripts/ui_package_install.test.mjs scripts/run_parallel_builds.test.mjs scripts/build_assets.test.mjs scripts/dev_desktop_build_cache.test.mjs scripts/redevplugin_build_cache.test.mjs scripts/dev_desktop_gateways.test.mjs internal/envapp/ui_src/scripts/buildEnvApp.node-test.mjs
run_step "testing development launch lifecycle" ./scripts/dev_desktop_signal_cleanup_test.sh
run_step "testing development build proxy settings" node --test scripts/dev_desktop_build_proxy.test.mjs
run_step "testing Desktop bundle source identity" node --test scripts/desktop_bundle_build_contract.test.mjs scripts/verify_desktop_runtime_source.test.mjs scripts/desktop_signed_manifest.test.mjs scripts/security_scan_boundaries.test.mjs scripts/security_dependency_contract.test.mjs
run_step "testing portable macOS package verification" node --test scripts/verify_macos_desktop_update_package.test.mjs
run_step "testing offline package contents" node --test scripts/desktop_package_policy.test.mjs scripts/stage_computer_package.test.mjs
run_step "testing official Node archive acquisition" node --test scripts/resolve_node_archive.test.mjs
run_step "checking release artifact collector syntax" node --check scripts/collect_release_artifacts.mjs
run_step "testing release artifact collector" node --test scripts/collect_release_artifacts.test.mjs scripts/package_center_release.test.mjs
run_step "testing self-contained installation bootstrap" node --test scripts/install_bootstrap_contract.test.mjs
run_step "testing self-contained installer contracts" env GOWORK=off go test ./internal/installer ./cmd/redeven-installer
run_step "testing ReDevPlugin release artifact verifier" ./scripts/check_redevplugin_release_artifacts.sh --self-test
run_step "testing ReDevPlugin consumption gate" ./scripts/check_redevplugin_consumption_gate.sh --self-test
run_step "testing ReDevPlugin artifact staging" ./scripts/stage_redevplugin_release_artifacts.sh --self-test
fi
if [[ "$group" == workbench ]]; then
  changed="$(git diff --name-only "${base}...${tip}")"
  if grep -Eq '^(internal/(envapp|flower_ui|tessiven_ui|settings_ui)/|\.node-version$|scripts/(local_gate_groups\.json|check_final_integration\.sh|check_ui_tests\.sh)$)' <<< "$changed"; then
    run_step "qualifying Workbench interactions" ./scripts/check_ui_tests.sh --workbench
  fi
fi
if [[ "$group" == runtime ]]; then
run_step "checking ReDevPlugin integration" ./scripts/check_plugin_integration.sh --ci
run_step "checking Desktop plugin opening smoke syntax" node --check scripts/smoke_desktop_plugin_opening.mjs
run_step "checking Desktop plugin startup smoke syntax" node --check scripts/smoke_desktop_plugin_startup.mjs
run_step "checking Gateway protocol contract" ./scripts/check_gateway_protocol_contract.sh
run_step "checking Floret dependency boundary" ./scripts/check_floret_dependency_boundary.sh
run_step "testing SubAgent execution-authority continuity" env GOWORK=off go test ./internal/ai -run '^(TestSubagentInputOperationFreezesCompletePersonalAuthority|TestSubagentPendingInputReplayKeepsPersistedExecutionAuthority)$' -count=1 -timeout=30s
run_step "testing execution-authority conflict rejection" env GOWORK=off go test ./internal/ai/threadstore -run '^TestExecutionAuthority(IsStableAndScopedToRequestOrTurn|RejectsMissingOrInvalidPermission)$' -count=1 -timeout=30s
run_step "qualifying Redi history and thread isolation" ./scripts/check_flower_history_local.sh
run_step "checking model search review contracts" python3 scripts/model-catalog/test_generate.py
run_step "checking generated Agent model catalog" python3 scripts/model-catalog/generate.py --check
run_step "checking Redi live protocol" ./scripts/check_flower_live_protocol.sh
run_step "testing focused changed-package contracts" check_focused_changed_tests
fi
if [[ "$group" == hygiene ]]; then
run_step "checking open-source hygiene" ./scripts/open_source_hygiene_check.sh --all
run_step "checking OKF source integrity" ./scripts/okf/check_source_integrity.sh
run_step "checking OKF content quality" ./scripts/okf/check_content_quality.sh --strict
run_step "verifying OKF bundle" ./scripts/build_okf_bundle.sh --verify-only
fi

if [[ "$group" == desktop-preload ]]; then
  changed="$(git diff --name-only "${base}...${tip}")"
  if grep -Eq '^(desktop/|scripts/(desktop_test_electron\.mjs|local_gate\.py|local_gate_groups\.json|check_final_integration\.sh)$)' <<< "$changed"; then
    (cd desktop && run_step "testing native Desktop preload contracts" ui_pkg_run_pnpm exec vitest run src/build/desktopPreloadRuntime.test.ts)
  fi
fi

if [ -n "$(git status --porcelain)" ]; then
  echo "[ERROR] final integration gate changed the worktree" >&2
  git status --short >&2
  exit 1
fi

echo "[INFO] final integration gate passed for ${tip} on base ${base}"
