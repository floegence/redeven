#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)
ROOT_DIR=$(cd -- "$SCRIPT_DIR/.." &> /dev/null && pwd)

source "$SCRIPT_DIR/ui_package_common.sh"

build_envapp_ui() {
  local dir="$ROOT_DIR/internal/envapp/ui_src"
  if [ ! -d "$dir" ]; then
    log "Env App UI: skipped (missing: $dir)"
    return 0
  fi

  ui_pkg_log ""
  ui_pkg_log "Env App UI: building..."
  (
    cd "$dir"
    ui_pkg_ensure_dependencies "$dir"
    ui_pkg_run_pnpm build
  )
  ui_pkg_log "Env App UI: done."
}

build_codeapp_ui() {
  local dir="$ROOT_DIR/internal/codeapp/ui_src"
  if [ ! -d "$dir" ]; then
    log "Code App UI: skipped (missing: $dir)"
    return 0
  fi

  if ! command -v npm >/dev/null 2>&1; then
    ui_pkg_die "npm not found (install Node.js)"
  fi

  ui_pkg_log ""
  ui_pkg_log "Code App UI: building..."
  (
    cd "$dir"
    ui_pkg_ensure_dependencies "$dir"
    npm run --silent build
  )
  ui_pkg_log "Code App UI: done."
}

build_okf_bundle() {
  local script="$ROOT_DIR/scripts/build_okf_bundle.sh"
  if [ ! -x "$script" ]; then
    ui_pkg_die "missing executable OKF bundle builder: $script"
  fi

  ui_pkg_log ""
  ui_pkg_log "OKF bundle: building..."
  "$script"
  ui_pkg_log "OKF bundle: done."
}

prepare_desktop_ui_dependencies() {
  local dir="$ROOT_DIR/desktop"
  # Env App imports Desktop's shared Redi surface, whose dependencies resolve
  # from Desktop even when the source checkout has no installed packages.
  (
    cd "$dir"
    ui_pkg_ensure_dependencies "$dir"
  )
}

verify_third_party_notices() {
  local script="$ROOT_DIR/scripts/generate_third_party_notices.mjs"
  if [ ! -f "$script" ]; then
    ui_pkg_die "missing third-party notice generator: $script"
  fi
  if ! command -v node >/dev/null 2>&1; then
    ui_pkg_die "node not found (required to verify third-party notices)"
  fi

  ui_pkg_log ""
  ui_pkg_log "Third-party notices: verifying..."
  node "$script" --check
  ui_pkg_log "Third-party notices: done."
}

main() {
  ui_pkg_log "Building redeven embedded assets..."
  ui_pkg_log "ROOT_DIR: $ROOT_DIR"
  if [ "${REDEVEN_AGENT_FORCE_INSTALL:-}" = "1" ]; then
    ui_pkg_log "REDEVEN_AGENT_FORCE_INSTALL=1 (dependency reinstall enabled)"
  fi

  prepare_desktop_ui_dependencies
  if [ "${REDEVEN_ASSET_BUILD_PROFILE:-}" = development ]; then
    export SCRIPT_DIR ROOT_DIR
    export -f build_envapp_ui build_codeapp_ui build_okf_bundle
    if [ "${1:-}" = --with-runtime ]; then
      cd "$ROOT_DIR/internal/envapp/ui_src"
      ui_pkg_ensure_dependencies "$PWD"
      ui_pkg_run_pnpm build "$@"
      return
    fi
    # Each package owns separate outputs. Dependency preparation remains owned
    # by its package; Desktop was prepared before either renderer reads it.
    node "$SCRIPT_DIR/run_parallel_builds.mjs" \
      --task Env-App bash -euc 'source "$SCRIPT_DIR/ui_package_common.sh"; build_envapp_ui' \
      --task Code-App bash -euc 'source "$SCRIPT_DIR/ui_package_common.sh"; build_codeapp_ui' \
      --task Knowledge bash -euc 'source "$SCRIPT_DIR/ui_package_common.sh"; build_okf_bundle'
  else
    build_envapp_ui
    build_codeapp_ui
    build_okf_bundle
    # Release verification reads installed metadata after every package task.
    # Development freshness is enforced by staged checks and the main gate.
    verify_third_party_notices
  fi

  ui_pkg_log ""
  ui_pkg_log "All embedded assets built."
}

if [ "${1:-}" = --locked-embeds ]; then
  shift
  emit=$1; shift
  export SCRIPT_DIR ROOT_DIR
  export -f build_codeapp_ui build_okf_bundle
  tasks=()
  reused=()
  for component in env code okf; do
    reuse=''
    if [ -n "${REDEVEN_DEV_COMPONENT_KEYS:-}" ]; then
      reuse=$(node "$SCRIPT_DIR/dev_desktop_build_cache.mjs" reuse "$ROOT_DIR" "$REDEVEN_STATE_ROOT" "$REDEVEN_DEV_COMPONENT_KEYS" "$component")
    fi
    reused+=("$reuse")
    if [ -n "$reuse" ]; then
      ui_pkg_log "Reusing verified $component assets."
    elif [ "$component" = env ]; then
      tasks+=(--task Env-App sh -ec "$emit")
    elif [ "$component" = okf ]; then
      tasks+=(--task Knowledge bash -euc 'source "$SCRIPT_DIR/ui_package_common.sh"; build_okf_bundle')
    else
      tasks+=(--task Code-App bash -euc 'source "$SCRIPT_DIR/ui_package_common.sh"; build_codeapp_ui')
    fi
  done
  if [ "${#tasks[@]}" -gt 0 ]; then
    node "$SCRIPT_DIR/run_parallel_builds.mjs" "${tasks[@]}"
  fi
  if [ -n "${REDEVEN_DEV_EMBED_RECEIPT:-}" ]; then
    node "$SCRIPT_DIR/dev_desktop_build_cache.mjs" embeds "$ROOT_DIR" "${reused[@]}" > "$REDEVEN_DEV_EMBED_RECEIPT"
  fi
  exec "$@"
fi

main "$@"
