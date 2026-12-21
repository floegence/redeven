#!/usr/bin/env bash

ui_pkg_log() {
  printf '%s\n' "$*"
}

ui_pkg_die() {
  printf 'Error: %s\n' "$*" >&2
  exit 1
}

ui_pkg_electron_binary() (
  cd -- "$1" || return 1
  # Electron can download lazily during require(), including inherited installer
  # output. Keep those diagnostics on stderr and return only its exported path.
  node -e 'require("node:fs").writeFileSync(3, require("electron"))' 3>&1 1>&2
)

ui_pkg_require_node_26() {
  local root_dir="${1:-${ROOT_DIR:-}}"
  local required_version
  local actual_version

  if [ -z "$root_dir" ] || [ ! -f "$root_dir/.node-version" ]; then
    ui_pkg_die "repository .node-version is required"
  fi
  required_version=$(tr -d '\r\n' < "$root_dir/.node-version")
  case "$required_version" in
    26.*) ;;
    *) ui_pkg_die "repository .node-version must select Node.js 26.x" ;;
  esac
  if ! command -v node >/dev/null 2>&1; then
    ui_pkg_die "node not found (install Node.js 26.x)"
  fi
  actual_version=$(node -p 'process.versions.node')
  if [ "${actual_version%%.*}" != "26" ]; then
    ui_pkg_die "Node.js 26.x is required; found v${actual_version}"
  fi
}

ui_pkg_check_modules_dir() {
  [ ! -L "$1/node_modules" ] || ui_pkg_die "Cannot prepare dependencies through a symlink: $1/node_modules"
}

ui_pkg_corepack_version() {
  local version
  version=$(tr -d '\r\n' < "$ROOT_DIR/.corepack-version") || return $?
  [[ "$version" =~ ^[0-9]+[.][0-9]+[.][0-9]+$ ]] || ui_pkg_die "Invalid .corepack-version"
  printf '%s\n' "$version"
}

ui_pkg_run_pnpm() {
  ui_pkg_require_node_26 "${ROOT_DIR:?ROOT_DIR is required}"
  local version manager
  version=$(ui_pkg_corepack_version) || return $?
  manager=$(node -p 'require("./package.json").packageManager ?? ""') || return $?
  [[ "$manager" =~ ^pnpm@[0-9]+[.][0-9]+[.][0-9]+$ ]] || ui_pkg_die "Expected an exact pnpm packageManager in $PWD/package.json"
  # Corepack may need the pinned release even for the first version probe.
  local -x COREPACK_ENABLE_DOWNLOAD_PROMPT=0
  if [ "${1:-}" = install ]; then
    ui_pkg_check_modules_dir "$PWD"
    # Let pnpm repair an incompatible store layout in a terminal too, without
    # changing CI behavior for lifecycle scripts or forcing a reinstall.
    set -- "$@" --config.confirm-modules-purge=false --config.update-notifier=false
  fi
  local -x COREPACK_ENABLE_NETWORK="${COREPACK_ENABLE_NETWORK:-1}"
  if [ "${npm_config_offline:-}" = true ]; then COREPACK_ENABLE_NETWORK=0; fi
  local tool=corepack
  if ! command -v corepack >/dev/null 2>&1 || [ "$(corepack --version)" != "$version" ]; then
    # Node 26 ships without Corepack. Bootstrap only the pinned tool, outside
    # the checkout, without changing global shims or passing npm flags to pnpm.
    local prefix="${COREPACK_HOME:-${XDG_CACHE_HOME:-$HOME/.cache}/node/corepack}/redeven-$version"
    tool="$prefix/node_modules/.bin/corepack"
    if [ ! -x "$tool" ] || [ "$("$tool" --version)" != "$version" ]; then
      local fetch=--prefer-offline
      if [ "$COREPACK_ENABLE_NETWORK" = 0 ]; then fetch=--offline; fi
      env -u npm_config_store_dir npm install --prefix "$prefix" "$fetch" --ignore-scripts \
        --no-save --no-package-lock --no-audit --no-fund --no-update-notifier "corepack@$version" >&2 || return $?
      [ "$("$tool" --version)" = "$version" ] || ui_pkg_die "Expected Corepack $version"
    fi
    local -x PATH="$prefix/node_modules/.bin:$PATH"
  fi
  "$tool" "$manager" "$@"
}

ui_pkg_first_broken_symlink_in_dir() {
  local dir="$1"
  local entry
  local restore_shopt

  if [ ! -d "$dir" ]; then
    return 1
  fi

  restore_shopt="$(shopt -p nullglob dotglob)"
  shopt -s nullglob dotglob

  for entry in "$dir"/* "$dir"/.[!.]* "$dir"/..?*; do
    if [ -L "$entry" ] && [ ! -e "$entry" ]; then
      printf '%s\n' "$entry"
      eval "$restore_shopt"
      return 0
    fi
  done

  eval "$restore_shopt"
  return 1
}

ui_pkg_first_broken_node_modules_link() {
  local dir="$1"
  local scope_dir
  local broken_link
  local restore_shopt

  broken_link="$(ui_pkg_first_broken_symlink_in_dir "$dir/node_modules")" && {
    printf '%s\n' "$broken_link"
    return 0
  }

  broken_link="$(ui_pkg_first_broken_symlink_in_dir "$dir/node_modules/.bin")" && {
    printf '%s\n' "$broken_link"
    return 0
  }

  restore_shopt="$(shopt -p nullglob)"
  shopt -s nullglob
  for scope_dir in "$dir/node_modules"/@*; do
    broken_link="$(ui_pkg_first_broken_symlink_in_dir "$scope_dir")" && {
      eval "$restore_shopt"
      printf '%s\n' "$broken_link"
      return 0
    }
  done
  eval "$restore_shopt"

  return 1
}

# One owner selects the manager from package.json, not compatibility lockfiles.
# Receipts bind successful installs to manifests, locks and toolchain versions.
ui_pkg_manager() {
  node -e 'const p=require(process.argv[1]); process.stdout.write(p.packageManager?.startsWith("pnpm@") ? "pnpm" : "npm")' "$1/package.json"
}

ui_pkg_install_identity() {
  local dir="$1" manager="$2" version
  if [ "$manager" = pnpm ]; then version=$(cd "$dir" && ui_pkg_run_pnpm --version) || return $?; else version=$(npm --version) || return $?; fi
  node -e '
    const fs=require("node:fs"), crypto=require("node:crypto"), path=require("node:path");
    const [dir, manager, version]=process.argv.slice(1);
    const hash=crypto.createHash("sha256");
    hash.update(JSON.stringify([1, manager, version, process.version, process.platform, process.arch,
      process.env.NODE_ENV || "", process.env.npm_config_omit || "", process.env.npm_config_ignore_scripts || ""]));
    const inputs = ["package.json", manager === "pnpm" ? "pnpm-lock.yaml" : "package-lock.json", ".npmrc"];
    if (manager === "pnpm") inputs.push("pnpm-workspace.yaml");
    for(const name of inputs)
      hash.update(name+"\0"+(fs.existsSync(path.join(dir,name)) ? fs.readFileSync(path.join(dir,name)) : "missing"));
    process.stdout.write(hash.digest("hex"));
  ' "$dir" "$manager" "$version"
}

ui_pkg_need_install() {
  local dir="$1" broken_link manager identity receipt
  [ "${REDEVEN_AGENT_FORCE_INSTALL:-}" != 1 ] || return 0
  [ -d "$dir/node_modules" ] || return 0
  if broken_link="$(ui_pkg_first_broken_node_modules_link "$dir")"; then
    ui_pkg_log "Dependency install looks stale (broken symlink: $broken_link)"
    return 0
  fi
  # Small launcher fixtures without a lockfile have no dependency install step.
  [ -f "$dir/pnpm-lock.yaml" ] || [ -f "$dir/package-lock.json" ] || return 1
  manager=$(ui_pkg_manager "$dir")
  receipt="$dir/node_modules/.redeven-install-v1"
  [ -f "$receipt" ] && [ ! -L "$receipt" ] || return 0
  if [ "$manager" = pnpm ]; then
    [ -f "$dir/node_modules/.modules.yaml" ] || return 0
  else
    [ -f "$dir/node_modules/.package-lock.json" ] || return 0
  fi
  identity=$(ui_pkg_install_identity "$dir" "$manager") || return 0
  [ "$(cat "$receipt")" != "$identity" ]
}

ui_pkg_ensure_dependencies() (
  local dir="$1" manager identity receipt
  ui_pkg_check_modules_dir "$dir"
  ui_pkg_need_install "$dir" || exit 0
  manager=$(ui_pkg_manager "$dir")
  identity=$(ui_pkg_install_identity "$dir" "$manager")
  receipt="$dir/node_modules/.redeven-install-v1"
  rm -f "$receipt"
  cd "$dir"
  ui_pkg_log "Installing $manager dependencies: $dir"
  if [ "$manager" = pnpm ]; then
    ui_pkg_run_pnpm install --frozen-lockfile || return $?
  else
    npm ci --no-audit --no-fund --no-update-notifier || return $?
  fi
  [ "$(ui_pkg_install_identity "$dir" "$manager")" = "$identity" ] || ui_pkg_die "Dependency inputs changed during installation; rerun from a stable checkout."
  printf '%s\n' "$identity" > "$receipt.tmp.$$"
  mv "$receipt.tmp.$$" "$receipt"
)
