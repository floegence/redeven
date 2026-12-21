#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)
ROOT_DIR=$(cd -- "$SCRIPT_DIR/.." &> /dev/null && pwd)

source "$SCRIPT_DIR/ui_package_common.sh"

infer_target_from_tarball() {
  local tarball_path="$1"
  local field="$2"
  local tarball_name

  tarball_name="$(basename -- "$tarball_path")"
  if [[ "$tarball_name" =~ ^redeven(-gateway)?_([^_]+)_([^_]+)\.tar\.gz$ ]]; then
    case "$field" in
      goos)
        printf '%s\n' "${BASH_REMATCH[2]}"
        return 0
        ;;
      goarch)
        printf '%s\n' "${BASH_REMATCH[3]}"
        return 0
        ;;
    esac
  fi

  return 1
}

resolve_target_goos() {
  local tarball_path="${1:-}"
  if [ -n "${REDEVEN_DESKTOP_BUNDLE_GOOS:-}" ]; then
    printf '%s\n' "${REDEVEN_DESKTOP_BUNDLE_GOOS}"
    return 0
  fi
  if [ -n "$tarball_path" ] && infer_target_from_tarball "$tarball_path" goos; then
    return 0
  fi
  if ! command -v go >/dev/null 2>&1; then
    ui_pkg_die "go not found (required to resolve desktop bundle GOOS)"
  fi
  go env GOOS
}

resolve_target_goarch() {
  local tarball_path="${1:-}"
  if [ -n "${REDEVEN_DESKTOP_BUNDLE_GOARCH:-}" ]; then
    printf '%s\n' "${REDEVEN_DESKTOP_BUNDLE_GOARCH}"
    return 0
  fi
  if [ -n "$tarball_path" ] && infer_target_from_tarball "$tarball_path" goarch; then
    return 0
  fi
  if ! command -v go >/dev/null 2>&1; then
    ui_pkg_die "go not found (required to resolve desktop bundle GOARCH)"
  fi
  go env GOARCH
}

resolve_binary_name() {
  local goos="$1"
  if [ "$goos" = "windows" ]; then
    printf 'redeven.exe\n'
    return 0
  fi
  printf 'redeven\n'
}

resolve_bundle_version() {
  if [ -n "${REDEVEN_DESKTOP_BUNDLE_VERSION:-}" ]; then
    printf '%s\n' "$REDEVEN_DESKTOP_BUNDLE_VERSION"
    return 0
  fi
  if [ -n "${REDEVEN_DESKTOP_VERSION:-}" ]; then
    printf '%s\n' "$REDEVEN_DESKTOP_VERSION"
    return 0
  fi
  node -e 'const version = String(require(process.argv[1]).version || "").trim(); if (!version) process.exit(1); process.stdout.write(`${version}\n`);' \
    "$ROOT_DIR/desktop/package.json" \
    || ui_pkg_die "desktop package version is unavailable"
}

validate_target() {
  local goos="$1"
  local goarch="$2"
  case "${goos}/${goarch}" in
    darwin/amd64|darwin/arm64|linux/amd64|linux/arm64|windows/amd64)
      ;;
    *)
      ui_pkg_die "unsupported desktop bundle target: ${goos}/${goarch}"
      ;;
  esac
}

assert_tarball_target() {
  local tarball_path="$1"
  local expected_goos="$2"
  local expected_goarch="$3"
  local label="$4"
  local actual_goos actual_goarch

  actual_goos=$(infer_target_from_tarball "$tarball_path" goos) || ui_pkg_die "$label filename has no target identity: $tarball_path"
  actual_goarch=$(infer_target_from_tarball "$tarball_path" goarch) || ui_pkg_die "$label filename has no target identity: $tarball_path"
  if [[ "$actual_goos/$actual_goarch" != "$expected_goos/$expected_goarch" ]]; then
    ui_pkg_die "$label target $actual_goos/$actual_goarch does not match requested target $expected_goos/$expected_goarch"
  fi
}

assert_go_binary_target() {
  local binary_path="$1"
  local expected_goos="$2"
  local expected_goarch="$3"
  local label="$4"
  local metadata actual_goos actual_goarch

  if ! command -v go >/dev/null 2>&1; then
    ui_pkg_die "go not found (required to verify $label target metadata)"
  fi
  metadata=$(go version -m "$binary_path") || ui_pkg_die "$label is not a verifiable Go binary: $binary_path"
  actual_goos=$(awk '$1 == "build" && $2 ~ /^GOOS=/ { sub(/^GOOS=/, "", $2); print $2 }' <<<"$metadata")
  actual_goarch=$(awk '$1 == "build" && $2 ~ /^GOARCH=/ { sub(/^GOARCH=/, "", $2); print $2 }' <<<"$metadata")
  if [[ "$actual_goos/$actual_goarch" != "$expected_goos/$expected_goarch" ]]; then
    ui_pkg_die "$label binary target $actual_goos/$actual_goarch does not match requested target $expected_goos/$expected_goarch"
  fi
}

assert_go_binary_build_identity() {
  local binary_path="$1"
  local expected_version="$2"
  local expected_commit="$3"
  local label="$4"
  local tarball_path="$5"
  # Go omits linker flags from trimpath build metadata. The Linux builder's
  # existing bundle manifest binds the version and commit to every archive byte.
  local source_manifest="${tarball_path%.tar.gz}.manifest.json"
  [[ -f "$source_manifest" && ! -L "$source_manifest" ]] || ui_pkg_die "$label requires its Linux source bundle manifest: $source_manifest"
  node "$SCRIPT_DIR/verify_desktop_runtime_source.mjs" \
    "$source_manifest" "$(dirname -- "$binary_path")" "$expected_version" "$expected_commit"
}

bundle_from_tarball() {
  local tarball_path="$1"
  local bundle_dir="$2"
  local goos="$3"
  local allow_args=(
    --allow-file redeven
    --optional-file computer.zip
    --allow-file LICENSE
    --allow-file THIRD_PARTY_NOTICES.md
  )
  local max_files=3

  if [ ! -f "$tarball_path" ]; then
    ui_pkg_die "desktop bundle tarball not found: $tarball_path"
  fi
  if ! command -v python3 >/dev/null 2>&1; then
    ui_pkg_die "python3 not found (required to inspect REDEVEN_DESKTOP_RUNTIME_TARBALL)"
  fi

  ui_pkg_log "Preparing desktop bundled runtime from release tarball..."
  ui_pkg_log "TARBALL: $tarball_path"

  if [[ "$goos" != "windows" ]]; then
    allow_args+=(
      --allow-file redevplugin-runtime
      --allow-file REDEVPLUGIN_THIRD_PARTY_NOTICES.md
      --allow-file REDEVPLUGIN_RUNTIME.spdx.json
      --allow-file redevplugin-runtime.provenance.json
      --allow-file redevplugin-runtime.sig
      --allow-file redevplugin-runtime.pem
      --allow-file .redevplugin-release-artifacts-verified.json
    )
    max_files=11
  fi
  "$SCRIPT_DIR/safe_extract_tar.py" \
    --archive "$tarball_path" \
    --dest "$bundle_dir" \
    "${allow_args[@]}" \
    --max-files "$max_files" \
    --max-archive-bytes 268435456 \
    --max-total-bytes 536870912
}

assert_bundle_inventory() {
  local bundle_dir="$1"
  local from_archive="$2"
  local goos="$3"
  BUNDLE_DIR="$bundle_dir" FROM_ARCHIVE="$from_archive" BUNDLE_GOOS="$goos" node <<'NODE'
const { lstatSync, readdirSync } = require("node:fs");
const { join } = require("node:path");
const expected = [
  "desktop-bundle-manifest.json",
];
if (process.env.BUNDLE_GOOS !== "windows") expected.push("computer");
if (process.env.BUNDLE_GOOS === "windows") expected.push("redeven_linux_amd64.tar.gz");
else expected.push("redeven");
if (process.env.BUNDLE_GOOS !== "windows") expected.push(
  ".redevplugin-release-artifacts-verified.json",
  "REDEVPLUGIN_RUNTIME.spdx.json",
  "REDEVPLUGIN_THIRD_PARTY_NOTICES.md",
  "redevplugin-runtime",
  "redevplugin-runtime.pem",
  "redevplugin-runtime.provenance.json",
  "redevplugin-runtime.sig",
);
if (process.env.FROM_ARCHIVE === "1") expected.push("LICENSE", "THIRD_PARTY_NOTICES.md");
expected.sort();
const actual = readdirSync(process.env.BUNDLE_DIR).sort();
if (JSON.stringify(actual) !== JSON.stringify(expected)) {
  fail(`bundle inventory mismatch; got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}
for (const name of actual) {
  const stat = lstatSync(join(process.env.BUNDLE_DIR, name));
  if (name === "computer" && stat.isDirectory() && !stat.isSymbolicLink()) continue;
  if (stat.isSymbolicLink() || !stat.isFile()) fail(`bundle entry must be a regular file: ${name}`);
}
function fail(message) {
  console.error(`[desktop-bundle] ${message}`);
  process.exit(1);
}
NODE
}

write_bundle_manifest() {
  local bundle_dir="$1"
  local goos="$2"
  local goarch="$3"
  local version="$4"
  local commit="$5"
	BUNDLE_DIR="$bundle_dir" BUNDLE_GOOS="$goos" BUNDLE_GOARCH="$goarch" \
	    BUNDLE_VERSION="$version" BUNDLE_COMMIT="$commit" \
	    BUNDLE_PROVENANCE="${REDEVEN_DESKTOP_BUNDLE_PROVENANCE:-packaged_bundle}" node <<'NODE'
const { createHash } = require("node:crypto");
const { lstatSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

const root = process.env.BUNDLE_DIR;
const platform = process.env.BUNDLE_GOOS;
const architecture = process.env.BUNDLE_GOARCH;
const version = String(process.env.BUNDLE_VERSION || "").trim();
const commit = String(process.env.BUNDLE_COMMIT || "").trim();
const provenance = String(process.env.BUNDLE_PROVENANCE || "").trim();
if (!root || !version || !commit) fail("bundle version and commit are required");
if (provenance !== "packaged_bundle" && provenance !== "development_bundle") fail("bundle provenance is invalid");

function descriptor(name, executable) {
  const filePath = join(root, name);
  const stat = lstatSync(filePath);
  if (stat.isSymbolicLink() || !stat.isFile()) fail(`bundle entry must be a regular file: ${name}`);
  if (executable && (stat.mode & 0o111) === 0) fail(`bundle entry must be executable: ${name}`);
  const bytes = readFileSync(filePath);
  return {
    path: name,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    size_bytes: bytes.length,
    executable,
  };
}

const runtimeFiles = platform === "windows"
  ? [["redeven_linux_amd64.tar.gz", false]]
  : platform !== "windows"
  ? [
      ["redeven", true],
      ["redevplugin-runtime", true],
      [".redevplugin-release-artifacts-verified.json", false],
      ["REDEVPLUGIN_RUNTIME.spdx.json", false],
      ["REDEVPLUGIN_THIRD_PARTY_NOTICES.md", false],
      ["redevplugin-runtime.pem", false],
      ["redevplugin-runtime.provenance.json", false],
      ["redevplugin-runtime.sig", false],
    ]
  : [["redeven", true]];
const runtimeSuite = runtimeFiles.map(([name, executable]) => descriptor(name, executable));
const managedWSLArchive = platform === "windows" ? runtimeSuite[0] : null;
const managedWSLArchiveFiles = [
  "computer.zip",
  ".redevplugin-release-artifacts-verified.json",
  "LICENSE",
  "REDEVPLUGIN_RUNTIME.spdx.json",
  "REDEVPLUGIN_THIRD_PARTY_NOTICES.md",
  "THIRD_PARTY_NOTICES.md",
  "redeven",
  "redevplugin-runtime",
  "redevplugin-runtime.pem",
  "redevplugin-runtime.provenance.json",
  "redevplugin-runtime.sig",
].sort((left, right) => left.localeCompare(right));
const suiteIdentity = {
  schema_version: 1,
  files: runtimeSuite.map((artifact) => ({
    name: artifact.path,
    sha256: `sha256:${artifact.sha256}`,
    size_bytes: artifact.size_bytes,
    executable: artifact.executable,
  })).sort((left, right) => left.name.localeCompare(right.name)),
};
const manifest = {
  schema_version: 5,
  computer_manifest_sha256: platform === "windows" ? null : createHash("sha256").update(readFileSync(join(root, "computer", "manifest.json"))).digest("hex"),
  version: version.startsWith("v") ? version : `v${version}`,
  commit,
  platform,
  architecture,
  provenance,
  distribution_kind: platform === "windows" ? "managed_wsl_archive" : "bundled_host_runtime",
  managed_wsl_runtime: managedWSLArchive ? {
    archive_path: managedWSLArchive.path,
    archive_sha256: managedWSLArchive.sha256,
    archive_size_bytes: managedWSLArchive.size_bytes,
    platform: "linux",
    architecture: "amd64",
    version: version.startsWith("v") ? version : `v${version}`,
    commit,
    archive_files: managedWSLArchiveFiles,
  } : null,
  runtime_files: runtimeSuite,
  runtime_files_sha256: `sha256:${createHash("sha256").update(JSON.stringify(suiteIdentity)).digest("hex")}`,
};
writeFileSync(join(root, "desktop-bundle-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });

function fail(message) {
  console.error(`[desktop-bundle] ${message}`);
  process.exit(1);
}
NODE
}

restore_development_component() {
  local component="$1" destination="$2" reused
  if [[ "${REDEVEN_DESKTOP_BUNDLE_PROVENANCE:-}" != development_bundle || -z "${REDEVEN_DEV_COMPONENT_KEYS:-}" ]]; then
    return 1
  fi
  reused=$(node "$SCRIPT_DIR/dev_desktop_build_cache.mjs" restore "$ROOT_DIR" "$REDEVEN_STATE_ROOT" "$REDEVEN_DEV_COMPONENT_KEYS" "$component" "$destination") || exit 1
  if [[ "$reused" == yes ]]; then
    ui_pkg_log "Reusing verified $component resources."
    return 0
  fi
  return 1
}

stage_development_computer() {
  if restore_development_component computer "$1"; then
    if [[ "$2" == darwin ]]; then
      local app='Redeven Desktop Access Dev.app'
      if [[ -n "${REDEVEN_DESKTOP_MAC_IDENTITY:-}" ]]; then app='Redeven Desktop Access.app'; fi
      node "$SCRIPT_DIR/desktop_access_signing.mjs" >/dev/null
      /usr/bin/codesign --verify --strict "$1/computer/$app"
      /usr/bin/codesign --verify --strict "$1/computer/redeven-browser-bridge"
    fi
    return 0
  fi
  node "$SCRIPT_DIR/stage_computer_resources.mjs" "$1/computer" "$2" "$3"
}

stage_redevplugin_runtime() {
  local bundle_dir="$1"
  local goos="$2"
  local goarch="$3"
  local tmpdir

  restore_development_component plugin "$bundle_dir" && return 0
  tmpdir="$(mktemp -d "$(dirname -- "$bundle_dir")/.plugin.XXXXXX")"
  ui_pkg_log "Building the verified ReDevPlugin runtime from published source crates..."
  if ! "$SCRIPT_DIR/stage_redevplugin_release_artifacts.sh" \
    --dest-dir "$tmpdir/redevplugin-release" \
    --redeven-goos "$goos" \
    --redeven-goarch "$goarch" \
    --runtime-out "$bundle_dir/redevplugin-runtime"
  then
    rm -rf "$tmpdir"
    return 1
  fi
  rm -rf "$tmpdir"
}

build_go_command() {
  local goos="$1"
  local goarch="$2"
  local output_path="$3"
  local command_path="$4"
  local version="$5"
  local commit="$6"
  local build_time="$7"

  "$SCRIPT_DIR/build_runtime_binary.sh" \
    --goos "$goos" \
    --goarch "$goarch" \
    --output "$output_path" \
    --command "$command_path" \
    --version "$version" \
    --commit "$commit" \
    --build-time "$build_time"
}

bundle_from_source() {
  local goos="$1"
  local goarch="$2"
  local output_path="$3"
  local version="$4"
  local commit="$5"

  if ! command -v go >/dev/null 2>&1; then
    ui_pkg_die "go not found (required to build the desktop bundled runtime)"
  fi

  local build_time="${REDEVEN_DESKTOP_BUNDLE_BUILD_TIME:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}"
  local source_identity="${6:-}"
  if [[ -z "$source_identity" ]]; then
    source_identity=$(node "$SCRIPT_DIR/source_build_identity.mjs" capture "$ROOT_DIR" "$commit")
  fi

  ui_pkg_log "Building desktop bundled runtime from the current repository..."
  ui_pkg_log "TARGET: ${goos}-${goarch}"
  ui_pkg_log "OUTPUT: $output_path"

  "$SCRIPT_DIR/build_runtime_binary.sh" \
    --check-only \
    --goos "$goos" \
    --goarch "$goarch"
  if [[ "${REDEVEN_DESKTOP_BUNDLE_PROVENANCE:-}" == development_bundle && "${REDEVEN_ASSET_BUILD_PROFILE:-}" == development ]]; then
    "$SCRIPT_DIR/build_assets.sh" --with-runtime "$SCRIPT_DIR/build_desktop_bundled_runtime.sh" --compile-runtime \
      "$source_identity" "$goos" "$goarch" "$output_path" ./cmd/redeven "$version" "$commit" "$build_time"
    return
  fi
  "$SCRIPT_DIR/build_assets.sh"
  compile_runtime "$source_identity" "$goos" "$goarch" "$output_path" ./cmd/redeven "$version" "$commit" "$build_time"
}

compile_runtime() {
  local source_identity="$1"; shift
  node "$SCRIPT_DIR/source_build_identity.mjs" verify "$ROOT_DIR" "$source_identity"
  build_go_command "$@"
  node "$SCRIPT_DIR/source_build_identity.mjs" verify "$ROOT_DIR" "$source_identity"
}

main() {
  if [ "${1:-}" = --compile-runtime ]; then shift; compile_runtime "$@"; return; fi
  local goos goarch binary_name bundle_parent bundle_dir bundle_path
  local staging_parent working_bundle working_bundle_path
  local tarball_path from_archive bundle_version bundle_commit
  tarball_path="${REDEVEN_DESKTOP_RUNTIME_TARBALL:-${REDEVEN_DESKTOP_AGENT_TARBALL:-}}"
  goos="$(resolve_target_goos "$tarball_path")"
  goarch="$(resolve_target_goarch "$tarball_path")"
  binary_name="$(resolve_binary_name "$goos")"
  if [ "$goos" = "windows" ]; then
    binary_name="redeven_linux_amd64.tar.gz"
  fi
	if [ -n "${REDEVEN_DESKTOP_BUNDLE_OUTPUT_DIR:-}" ]; then
		case "$REDEVEN_DESKTOP_BUNDLE_OUTPUT_DIR" in
			/*) ;;
			*) ui_pkg_die "REDEVEN_DESKTOP_BUNDLE_OUTPUT_DIR must be absolute" ;;
		esac
		bundle_dir="$REDEVEN_DESKTOP_BUNDLE_OUTPUT_DIR"
		bundle_parent="$(dirname -- "$bundle_dir")"
	else
		bundle_parent="$ROOT_DIR/desktop/.bundle"
		bundle_dir="$bundle_parent/${goos}-${goarch}"
	fi
  bundle_path="$bundle_dir/$binary_name"
  bundle_version="$(resolve_bundle_version)"
  bundle_commit="${REDEVEN_DESKTOP_BUNDLE_COMMIT:-$(git -C "$ROOT_DIR" rev-parse --short=12 HEAD)}"

  ui_pkg_log "Preparing desktop bundled runtime..."
  ui_pkg_log "ROOT_DIR: $ROOT_DIR"
  validate_target "$goos" "$goarch"
  mkdir -p "$bundle_parent"
  staging_parent=$(mktemp -d "$bundle_parent/.${goos}-${goarch}.stage.XXXXXX")
  working_bundle="$staging_parent/bundle"
  working_bundle_path="$working_bundle/$binary_name"
  # Capture the owned path before Bash unwinds function-local variables on error.
  trap "$(printf 'rm -rf -- %q' "$staging_parent")" EXIT

  if [ "$goos" = "windows" ]; then
    if [ -z "$tarball_path" ]; then
      ui_pkg_die "REDEVEN_DESKTOP_RUNTIME_TARBALL must point to redeven_linux_amd64.tar.gz for a Windows Desktop bundle"
    fi
    from_archive=1
    assert_tarball_target "$tarball_path" linux amd64 "Redeven managed WSL runtime archive"
    inspection_bundle="$staging_parent/managed-wsl-inspection"
    bundle_from_tarball "$tarball_path" "$inspection_bundle" linux
    assert_go_binary_target "$inspection_bundle/redeven" linux amd64 "Redeven managed WSL runtime"
    assert_go_binary_build_identity "$inspection_bundle/redeven" "$bundle_version" "$bundle_commit" "Redeven managed WSL runtime" "$tarball_path"
    mkdir -p "$working_bundle"
    cp "$tarball_path" "$working_bundle_path"
    cp "$inspection_bundle/LICENSE" "$inspection_bundle/THIRD_PARTY_NOTICES.md" "$working_bundle/"
  elif [ -n "$tarball_path" ]; then
    from_archive=1
    assert_tarball_target "$tarball_path" "$goos" "$goarch" "Redeven runtime archive"
    bundle_from_tarball "$tarball_path" "$working_bundle" "$goos"
  else
    from_archive=0
    mkdir -p "$working_bundle"
    if [ "${REDEVEN_DESKTOP_BUNDLE_PROVENANCE:-}" = development_bundle ]; then
      local source_identity node_arch="$goarch"
      source_identity="${REDEVEN_DEV_SOURCE_IDENTITY:-}"
      if [[ -z "$source_identity" ]]; then
        source_identity=$(node "$SCRIPT_DIR/source_build_identity.mjs" capture "$ROOT_DIR" "$bundle_commit")
      elif [[ "$(git -C "$ROOT_DIR" rev-parse --verify --end-of-options "${bundle_commit}^{commit}")" != "$(git -C "$ROOT_DIR" rev-parse HEAD)" ]]; then
        ui_pkg_die 'The checkout no longer matches the requested commit.'
      fi
      [ "$node_arch" != amd64 ] || node_arch=x64
      # Distinct outputs share read-only source/dependencies. Go still waits for
      # embedded assets inside bundle_from_source; publication waits for all.
      export SCRIPT_DIR ROOT_DIR
      export -f bundle_from_source compile_runtime build_go_command stage_redevplugin_runtime stage_development_computer restore_development_component ui_pkg_log ui_pkg_die
      node "$SCRIPT_DIR/run_parallel_builds.mjs" \
        --task Go-modules node "$SCRIPT_DIR/dev_desktop_go_modules.mjs" \
        --task Assets-Go bash -euc 'bundle_from_source "$@"' build "$goos" "$goarch" "$working_bundle_path" "$bundle_version" "$bundle_commit" "$source_identity" \
        --task Plugin bash -euc 'stage_redevplugin_runtime "$@"' build "$working_bundle" "$goos" "$goarch" \
        --task Computer bash -euc 'stage_development_computer "$@"' build "$working_bundle" "$goos" "$node_arch"
      node "$SCRIPT_DIR/source_build_identity.mjs" verify "$ROOT_DIR" "$source_identity"
    else
      bundle_from_source "$goos" "$goarch" "$working_bundle_path" "$bundle_version" "$bundle_commit"
      stage_redevplugin_runtime "$working_bundle" "$goos" "$goarch"
    fi
  fi

  if [ ! -f "$working_bundle_path" ]; then
    ui_pkg_die "desktop bundled runtime not found after preparation: $working_bundle_path"
  fi
  if [ "$goos" != "windows" ]; then
    assert_go_binary_target "$working_bundle_path" "$goos" "$goarch" "Redeven runtime"
    "$SCRIPT_DIR/check_redevplugin_consumption_gate.sh" \
      --scan-root "$working_bundle" \
      --runtime-target "${goos}/${goarch}"
  fi
  if [ "$goos" != "windows" ]; then
    local node_arch="$goarch"
    if [ "$node_arch" = "amd64" ]; then node_arch="x64"; fi
    rm -f "$working_bundle/computer.zip"
    if [ "$from_archive" -eq 1 ] || [ "${REDEVEN_DESKTOP_BUNDLE_PROVENANCE:-}" != development_bundle ]; then
      node "$SCRIPT_DIR/stage_computer_resources.mjs" "$working_bundle/computer" "$goos" "$node_arch"
    fi
  fi
  write_bundle_manifest "$working_bundle" "$goos" "$goarch" "$bundle_version" "$bundle_commit"
  assert_bundle_inventory "$working_bundle" "$from_archive" "$goos"

  if [ "$goos" != "windows" ]; then
    chmod +x "$working_bundle_path"
  fi
  "$SCRIPT_DIR/safe_extract_tar.py" --replace-dir "$working_bundle" --dest "$bundle_dir"
  rm -rf "$staging_parent"
  trap - EXIT
  ui_pkg_log "Desktop bundled runtime ready: $bundle_path"
  printf '%s\n' "$bundle_path"
}

main "$@"
