#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd -P)
ROOT_DIR=$(cd -- "$SCRIPT_DIR/.." &> /dev/null && pwd -P)
DESKTOP_DIR="$ROOT_DIR/desktop"

# shellcheck source=scripts/ui_package_common.sh
source "$SCRIPT_DIR/ui_package_common.sh"

OPEN_DEVTOOLS="${REDEVEN_DESKTOP_OPEN_DEVTOOLS:-1}"
REMOTE_DEBUGGING_PORT="${REDEVEN_DESKTOP_REMOTE_DEBUGGING_PORT:-}"
INSPECT_PORT="${REDEVEN_DESKTOP_INSPECT_PORT:-}"
LOCAL_UI_BIND="${REDEVEN_DESKTOP_LOCAL_UI_BIND:-}"
STOP_EXISTING=1
STOP_ONLY=0
DRY_RUN=0
REBUILD=0
RELOCATE_STORAGE=0
STOP_TIMEOUT_SECONDS="${REDEVEN_DESKTOP_STOP_TIMEOUT_SECONDS:-8}"
ELECTRON_ARGS=()
ELECTRON_DEBUG_ARGS=()
COLLECTED_PIDS=()
DEVELOPMENT_STATE_ROOT=""
DEVELOPMENT_OWNER=""
DEVELOPMENT_PORT_BASE=""
DEVELOPMENT_INSTANCE_ID=""
DEVELOPMENT_BUNDLE_ROOT=""
DEVELOPMENT_BUILD_KEY=""
DEVELOPMENT_SOURCE_IDENTITY=""
DEVELOPMENT_PORT_LEASE=""
DEVELOPMENT_PORT_LEASE_ROOT=""
DEVELOPMENT_DESKTOP_PID_FILE=""
PORTS_EXPLICIT=0
DESKTOP_PID=""
DEVELOPMENT_SERVICES_OWNED=0
SERVICE_HELPER_PID=""
BUILD_HELPER_PID=""
SHUTDOWN_REQUESTED=0
SHUTDOWN_EXIT_STATUS=0
CLEANUP_RUNNING=0
BUILD_PROXY_VARIABLES=()

if [ -n "$REMOTE_DEBUGGING_PORT" ] || [ -n "$INSPECT_PORT" ] || [ -n "$LOCAL_UI_BIND" ]; then
	PORTS_EXPLICIT=1
fi

usage() {
  cat <<'USAGE'
Usage: ./scripts/dev_desktop.sh [options] [-- <electron-args>]

Build and start Redeven Desktop, its local Runtime, and enabled local Gateways
saved in this development profile from the current uncommitted source tree.
Exiting the session stops these development services together. Remote, container,
URL, and unsaved Gateway services retain their independent lifecycle.
One failed local Gateway does not prevent Desktop from opening. Review its
diagnostics in Gateways, or disable/remove the connection while repairing it.
Saved local Gateways can use the default host directory or a custom location.
The embedded Env App Plugin UI is enabled for this development launch.
Development credentials use a private profile-local encryption key instead of
the system secret store. Profiles with existing Keychain credentials open a
recovery screen; only its explicit migration action requests authorization.
Keep the encryption key with this profile.
Dependencies sync automatically to the repository lockfiles without prompts.
Unchanged source, dependencies and toolchains reuse a verified build.
Changed or damaged inputs rebuild automatically; --rebuild forces preparation.
The profile follows the checkout across branches. Older source may reject newer
stored data; use a compatible Runtime or an isolated REDEVEN_STATE_ROOT. Clearing
build caches does not migrate or repair persisted data.
Retained plugin storage is checked before stopping or building. If relocation is
required, --relocate-storage explicitly stops this profile, runs the offline
relocation with its normal locks and journal, and then starts Desktop.
On macOS, dependency and bundle preparation inherit static system proxies when
no proxy environment variable is set. Explicit environment settings take priority.
The inferred proxies apply only to preparation, not the launched services.
On macOS, desktop access uses the unique Apple Development signing certificate,
or the unique Developer ID Application certificate when no development
certificate exists. Explicit identity settings take priority; ambiguity fails
before stopping existing services. Ad-hoc signing is not supported.
After building, keep the three newest development bundles plus the selected
bundle and any older bundles still referenced by running processes.

Options:
  --rebuild                 Rebuild even when the last verified build matches.
  --relocate-storage        Explicitly relocate this profile's pre-release storage offline.
  --no-devtools             Do not open Desktop DevTools automatically.
  --no-stop                 Skip Desktop shutdown; fails if this instance is still running.
  --stop-only               Stop this development Desktop, local Runtime, and local Gateways.
  --stop-runtimes           Retained alias; local development services are always stopped.
  --stop-timeout <seconds>  Seconds to wait before force-stopping processes (default: 8).
                            Normal exit, Ctrl+C, or SIGTERM stops the session's local services.
  --remote-debugging-port <port|0>
                            Electron Chrome DevTools Protocol port (checkout-derived default, 0 disables).
  --inspect-port <port|0>   Electron main-process inspector port (checkout-derived default, 0 disables).
  --dry-run                 Print the stop/start actions without changing processes.
  -h, --help                Show this help.

Environment:
  REDEVEN_DESKTOP_OPEN_DEVTOOLS=0|1
  REDEVEN_DESKTOP_AUTO_START_RUNTIME=0|1 (default: 1 for this development launch)
  REDEVEN_DESKTOP_REMOTE_DEBUGGING_PORT=<port|0> (overrides instance-derived default)
  REDEVEN_DESKTOP_INSPECT_PORT=<port|0> (overrides instance-derived default)
  REDEVEN_DESKTOP_LOCAL_UI_BIND=<loopback-host:port> (explicit Runtime bind override; otherwise uses saved configuration)
  REDEVEN_STATE_ROOT=<absolute isolated profile root>
  REDEVEN_DEV_STATE_BASE=<absolute parent for the stable checkout profile>
  REDEVEN_DEV_ALLOW_USER_STATE_ROOT=1 (required to explicitly use ~/.redeven)
  REDEVEN_DESKTOP_TEMP_ROOT=<absolute task-owned temporary directory>
  REDEVEN_DESKTOP_STOP_TIMEOUT_SECONDS=<seconds>
  REDEVEN_DESKTOP_SSH_RUNTIME_RELEASE_TAG=<vX.Y.Z|v0.0.0-dev>
  REDEVEN_DESKTOP_SSH_RUNTIME_SOURCE_ROOT=<redeven-checkout>
  REDEVEN_AGENT_FORCE_INSTALL=1
  REDEVEN_DESKTOP_ACCESS_SIGNING_IDENTITY=<certificate fingerprint or exact name>
  REDEVEN_DESKTOP_MAC_IDENTITY=<explicit production signing identity>
  REDEVEN_DEV_SYSTEM_PROXY=0 (disable macOS build proxy discovery)
  HTTPS_PROXY, HTTP_PROXY, ALL_PROXY, NO_PROXY (explicit build network policy)
USAGE
}

die_usage() {
  ui_pkg_die "$*"
}

is_enabled() {
  case "$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]' | tr -d ' \t\r\n')" in
    1|true|yes|on)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

validate_stop_timeout() {
  case "$STOP_TIMEOUT_SECONDS" in
    ''|*[!0-9]*)
      die_usage "--stop-timeout must be a non-negative integer"
      ;;
  esac
}

debug_port_disabled() {
  case "$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]' | tr -d ' \t\r\n')" in
    ''|0|false|no|off|disabled)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

validate_debug_port() {
  local label="$1"
  local value="$2"

  if debug_port_disabled "$value"; then
    return 0
  fi
  case "$value" in
    *[!0-9]*)
      die_usage "$label must be a TCP port number, or 0 to disable it"
      ;;
  esac
  if [ "$value" -lt 1 ] || [ "$value" -gt 65535 ]; then
    die_usage "$label must be between 1 and 65535, or 0 to disable it"
  fi
}

resolve_absolute_path() {
  local candidate="$1"
  node -e '
    const fs = require("node:fs");
    const path = require("node:path");
    let cursor = path.resolve(process.argv[1]);
    const suffix = [];
    while (!fs.existsSync(cursor)) {
      const parent = path.dirname(cursor);
      if (parent === cursor) break;
      suffix.unshift(path.basename(cursor));
      cursor = parent;
    }
    const canonicalParent = fs.realpathSync.native(cursor);
    process.stdout.write(path.join(canonicalParent, ...suffix));
  ' "$candidate"
}

resolve_development_state_root() {
	local checkout_name checkout_checksum instance_checksum state_base explicit_root user_state_root uses_user_state_root

  checkout_name="$(printf '%s' "$(basename "$ROOT_DIR")" | tr -cs '[:alnum:]_.-' '-')"
  checkout_checksum="$(printf '%s' "$ROOT_DIR" | cksum | awk '{print $1}')"
	# IMPORTANT: Profile identity follows the checkout, not its current branch.
	# A source downgrade must never reset or repair a newer upstream store. Use
	# an isolated REDEVEN_STATE_ROOT or return to a compatible published runtime.
	DEVELOPMENT_OWNER="${checkout_name}-${checkout_checksum}"
  explicit_root="${REDEVEN_STATE_ROOT:-}"
  if [ -n "$explicit_root" ]; then
    case "$explicit_root" in
      /*) ;;
      *) ui_pkg_die "REDEVEN_STATE_ROOT must be an absolute path for a development launch" ;;
    esac
    DEVELOPMENT_STATE_ROOT="$(resolve_absolute_path "$explicit_root")"
  else
    state_base="${REDEVEN_DEV_STATE_BASE:-${HOME:?HOME is required}/.redeven-dev}"
    case "$state_base" in
      /*) ;;
      *) ui_pkg_die "REDEVEN_DEV_STATE_BASE must be an absolute path" ;;
    esac
    DEVELOPMENT_STATE_ROOT="$(resolve_absolute_path "$state_base/$DEVELOPMENT_OWNER")"
	fi
	instance_checksum="$(printf '%s\0%s' "$ROOT_DIR" "$DEVELOPMENT_STATE_ROOT" | cksum | awk '{print $1}')"
	DEVELOPMENT_INSTANCE_ID="rdi-${instance_checksum}"
	DEVELOPMENT_PORT_BASE=$((24000 + (instance_checksum % 6000) * 4))
	DEVELOPMENT_PORT_LEASE_ROOT="$(resolve_absolute_path "${FLOEGENCE_TEST_RUN_DIR:-${HOME:?HOME is required}/.redeven-dev}/.port-leases")"
	DEVELOPMENT_DESKTOP_PID_FILE="$DEVELOPMENT_STATE_ROOT/desktop/dev-electron-v1.pid"

  user_state_root="$(resolve_absolute_path "${HOME:?HOME is required}/.redeven")"
  case "$DEVELOPMENT_STATE_ROOT/" in
    "$user_state_root"/*) uses_user_state_root=1 ;;
    *) uses_user_state_root=0 ;;
  esac
  if [ "$uses_user_state_root" -eq 1 ]; then
    if ! is_enabled "${REDEVEN_DEV_ALLOW_USER_STATE_ROOT:-0}"; then
      ui_pkg_die "development launch refuses the user state root; use an isolated REDEVEN_STATE_ROOT, or set REDEVEN_DEV_ALLOW_USER_STATE_ROOT=1 for an explicit high-risk opt-in"
    fi
    ui_pkg_log "WARNING: development launch explicitly uses the user state root: $DEVELOPMENT_STATE_ROOT"
  fi

  export REDEVEN_STATE_ROOT="$DEVELOPMENT_STATE_ROOT"
  export REDEVEN_DESKTOP_LOCAL_UI_BIND="$LOCAL_UI_BIND"
  export REDEVEN_DESKTOP_USER_DATA_ROOT="${REDEVEN_DESKTOP_USER_DATA_ROOT:-$DEVELOPMENT_STATE_ROOT/desktop/user-data}"
  export REDEVEN_DESKTOP_CACHE_ROOT="${REDEVEN_DESKTOP_CACHE_ROOT:-$DEVELOPMENT_STATE_ROOT/desktop/cache}"
	export REDEVEN_DESKTOP_TEMP_ROOT="${REDEVEN_DESKTOP_TEMP_ROOT:-$DEVELOPMENT_STATE_ROOT/desktop/temp}"
	export REDEVEN_DESKTOP_DEV_INSTANCE_ID="$DEVELOPMENT_INSTANCE_ID"
}

development_port_is_available() {
	local port="$1" allow_current_runtime="$2" pid
	if ! command -v lsof >/dev/null 2>&1; then
		ui_pkg_die "lsof is required to allocate isolated development ports"
	fi
	while IFS= read -r pid; do
		[ -n "$pid" ] || continue
		if [ "$allow_current_runtime" -eq 1 ] && process_is_current_development_runtime "$pid"; then
			continue
		fi
		return 1
	done < <(lsof -nP -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null | sort -u || true)
	return 0
}

acquire_development_port_lock() {
	local lock_path="$DEVELOPMENT_PORT_LEASE_ROOT/.allocation.lock" attempt
	mkdir -p "$DEVELOPMENT_PORT_LEASE_ROOT"
	chmod 700 "$DEVELOPMENT_PORT_LEASE_ROOT"
	for attempt in $(seq 1 100); do
		if mkdir "$lock_path" 2>/dev/null; then
			DEVELOPMENT_PORT_LEASE="$lock_path"
			return 0
		fi
		sleep 0.05
	done
	ui_pkg_die "timed out waiting for the development port allocation lock: $lock_path"
}

release_development_port_lock() {
	if [ -n "$DEVELOPMENT_PORT_LEASE" ]; then
		rmdir "$DEVELOPMENT_PORT_LEASE" 2>/dev/null || true
		DEVELOPMENT_PORT_LEASE=""
	fi
}

port_lease_available_locked() {
	local port="$1" owner_file owner
	owner_file="$DEVELOPMENT_PORT_LEASE_ROOT/port-$port.owner"
	if [ ! -e "$owner_file" ]; then
		return 0
	fi
	owner="$(sed -n '1p' "$owner_file" 2>/dev/null || true)"
	[ "$owner" = "$DEVELOPMENT_INSTANCE_ID" ]
}

claim_ports_locked() {
	local local_port="$1" cdp_port="$2" inspect_port="$3" port owner_file
	for port in "$local_port" "$cdp_port" "$inspect_port"; do
		debug_port_disabled "$port" && continue
		if ! port_lease_available_locked "$port"; then
			return 1
		fi
	done
	if [ "$DRY_RUN" -eq 0 ]; then
		for port in "$local_port" "$cdp_port" "$inspect_port"; do
			debug_port_disabled "$port" && continue
			owner_file="$DEVELOPMENT_PORT_LEASE_ROOT/port-$port.owner"
			if [ ! -e "$owner_file" ]; then
				(umask 077; printf '%s\n%s\n' "$DEVELOPMENT_INSTANCE_ID" "$DEVELOPMENT_STATE_ROOT" > "$owner_file")
			fi
		done
	fi
	return 0
}

allocate_development_ports() {
	local preferred_base candidate_base offset local_port cdp_port inspect_port explicit_local_port
	preferred_base="$DEVELOPMENT_PORT_BASE"
	if [ "$PORTS_EXPLICIT" -eq 1 ]; then
		explicit_local_port="${LOCAL_UI_BIND##*:}"
		local_port="${explicit_local_port:-0}"
		cdp_port="${REMOTE_DEBUGGING_PORT:-$((preferred_base + 1))}"
		inspect_port="${INSPECT_PORT:-$((preferred_base + 2))}"
		REMOTE_DEBUGGING_PORT="$cdp_port"
		INSPECT_PORT="$inspect_port"
		validate_debug_port "REDEVEN_DESKTOP_LOCAL_UI_BIND port" "$local_port"
		validate_debug_port "--remote-debugging-port" "$cdp_port"
		validate_debug_port "--inspect-port" "$inspect_port"
		acquire_development_port_lock
		if ! claim_ports_locked "$local_port" "$cdp_port" "$inspect_port"; then
			release_development_port_lock
			ui_pkg_die "an explicit development port is reserved by another Redeven dev instance"
		fi
		release_development_port_lock
		return 0
	fi

	acquire_development_port_lock
	for offset in $(seq 0 5999); do
		candidate_base=$((24000 + (((preferred_base - 24000) / 4 + offset) % 6000) * 4))
		local_port=0
		cdp_port=$((candidate_base + 1))
		inspect_port=$((candidate_base + 2))
		if ! port_lease_available_locked "$cdp_port" || ! port_lease_available_locked "$inspect_port"; then
			continue
		fi
		if ! development_port_is_available "$cdp_port" 0 || ! development_port_is_available "$inspect_port" 0; then
			continue
		fi
		claim_ports_locked "$local_port" "$cdp_port" "$inspect_port"
		DEVELOPMENT_PORT_BASE="$candidate_base"
		REMOTE_DEBUGGING_PORT="$cdp_port"
		INSPECT_PORT="$inspect_port"
		release_development_port_lock
		return 0
	done
	release_development_port_lock
	ui_pkg_die "no isolated development port window is available"
}

validate_local_ui_bind() {
  [ -n "$LOCAL_UI_BIND" ] || return 0
  local port
  case "$LOCAL_UI_BIND" in
    localhost:*|127.0.0.1:*|'[::1]':*) ;;
    *) die_usage "REDEVEN_DESKTOP_LOCAL_UI_BIND must use localhost, 127.0.0.1, or [::1]" ;;
  esac
  port="${LOCAL_UI_BIND##*:}"
  validate_debug_port "REDEVEN_DESKTOP_LOCAL_UI_BIND port" "$port"
  if debug_port_disabled "$port"; then
    die_usage "REDEVEN_DESKTOP_LOCAL_UI_BIND must use a stable non-zero development port"
  fi
  if ! debug_port_disabled "$REMOTE_DEBUGGING_PORT" && [ "$port" = "$REMOTE_DEBUGGING_PORT" ]; then
    die_usage "Local UI and CDP ports must be different"
  fi
  if ! debug_port_disabled "$INSPECT_PORT" && [ "$port" = "$INSPECT_PORT" ]; then
    die_usage "Local UI and inspector ports must be different"
  fi
  if ! debug_port_disabled "$REMOTE_DEBUGGING_PORT" && ! debug_port_disabled "$INSPECT_PORT" \
    && [ "$REMOTE_DEBUGGING_PORT" = "$INSPECT_PORT" ]; then
    die_usage "CDP and inspector ports must be different"
  fi
}

electron_args_include_switch() {
  local switch_name="$1"
  local arg

  if [ "${#ELECTRON_ARGS[@]}" -eq 0 ]; then
    return 1
  fi
  for arg in "${ELECTRON_ARGS[@]}"; do
    if [ "$arg" = "$switch_name" ] || [[ "$arg" == "$switch_name="* ]]; then
      return 0
    fi
  done
  return 1
}

electron_args_include_inspect_switch() {
  local arg

  if [ "${#ELECTRON_ARGS[@]}" -eq 0 ]; then
    return 1
  fi
  for arg in "${ELECTRON_ARGS[@]}"; do
    case "$arg" in
      --inspect|--inspect=*|--inspect-brk|--inspect-brk=*)
        return 0
        ;;
    esac
  done
  return 1
}

build_electron_debug_args() {
  ELECTRON_DEBUG_ARGS=()

  if ! debug_port_disabled "$REMOTE_DEBUGGING_PORT" && ! electron_args_include_switch "--remote-debugging-port"; then
    if ! electron_args_include_switch "--remote-debugging-address"; then
      ELECTRON_DEBUG_ARGS+=("--remote-debugging-address=127.0.0.1")
    fi
    ELECTRON_DEBUG_ARGS+=("--remote-debugging-port=$REMOTE_DEBUGGING_PORT")
  fi

  if ! debug_port_disabled "$INSPECT_PORT" && ! electron_args_include_inspect_switch; then
    ELECTRON_DEBUG_ARGS+=("--inspect=127.0.0.1:$INSPECT_PORT")
  fi
}

resolve_ssh_runtime_release_tag() {
  local explicit_tag="${REDEVEN_DESKTOP_SSH_RUNTIME_RELEASE_TAG:-}"

  if [ -n "$explicit_tag" ]; then
    printf '%s\n' "$explicit_tag"
    return 0
  fi

  printf '%s\n' "${REDEVEN_DESKTOP_BUNDLE_VERSION:-${REDEVEN_DESKTOP_VERSION:-v0.0.0-dev}}"
}

print_command() {
  local arg
  for arg in "$@"; do
    printf '%q ' "$arg"
  done
  printf '\n'
}

add_pid() {
  local pid="$1"
  local existing

  case "$pid" in
    ''|*[!0-9]*)
      return 0
      ;;
  esac
  if [ "$pid" -eq "$$" ]; then
    return 0
  fi

  if [ "${#COLLECTED_PIDS[@]}" -gt 0 ]; then
    for existing in "${COLLECTED_PIDS[@]}"; do
      if [ "$existing" = "$pid" ]; then
        return 0
      fi
    done
  fi
  COLLECTED_PIDS+=("$pid")
}

reset_collected_pids() {
  COLLECTED_PIDS=()
}

process_cwd() {
  local pid="$1"
  if ! command -v lsof >/dev/null 2>&1; then
    return 1
  fi
  lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -n 1
}

collect_desktop_pids() {
	local pid command cwd
	reset_collected_pids
	[ -f "$DEVELOPMENT_DESKTOP_PID_FILE" ] || return 0
	pid="$(sed -n '1p' "$DEVELOPMENT_DESKTOP_PID_FILE" 2>/dev/null || true)"
	case "$pid" in
		''|*[!0-9]*) return 0 ;;
	esac
	command="$(process_command "$pid")"
	cwd="$(process_cwd "$pid" || true)"
	case "$command" in
		*"--redeven-dev-instance=$DEVELOPMENT_INSTANCE_ID"*) ;;
		*) return 0 ;;
	esac
	if [ "$cwd" != "$DESKTOP_DIR" ]; then
		case "$command" in
			*"$DEVELOPMENT_STATE_ROOT/desktop/macos-launch/Redeven Desktop Dev.app/Contents/MacOS/"*" $DESKTOP_DIR"*) ;;
			*) return 0 ;;
		esac
	fi
	add_pid "$pid"
}

process_command() {
  ps -p "$1" -o command= 2>/dev/null || true
}

process_is_current_development_runtime() {
	local pid="$1" command
  command="$(process_command "$pid")"
  [ -n "$command" ] || return 1
	case "$command" in
		*"$DEVELOPMENT_STATE_ROOT/local-environment/runtime/managed/bin/redeven"*" run "*) ;;
		*) return 1 ;;
	esac
	case " $command " in
		*" --state-root $DEVELOPMENT_STATE_ROOT "*|*" --state-root=$DEVELOPMENT_STATE_ROOT "*) return 0 ;;
		*) return 1 ;;
	esac
}

stop_current_instance_runtime() {
	local managed_runtime="$DEVELOPMENT_STATE_ROOT/local-environment/runtime/managed/bin/redeven"
	local stop_binary="$managed_runtime"
	local runtime_root="$DEVELOPMENT_STATE_ROOT/local-environment"
	local runtime_state_root="$DEVELOPMENT_STATE_ROOT"
	local failed=0
	if [ -z "$DEVELOPMENT_BUNDLE_ROOT" ] && [ -f "$DEVELOPMENT_STATE_ROOT/desktop/dev-runtime-bundle-v1" ]; then
		local saved_bundle
		saved_bundle="$(cat "$DEVELOPMENT_STATE_ROOT/desktop/dev-runtime-bundle-v1")"
		if [[ "$saved_bundle" =~ ^"$DEVELOPMENT_STATE_ROOT/desktop/bundles/"[a-f0-9]{64}$ ]]; then
			DEVELOPMENT_BUNDLE_ROOT="$saved_bundle"
		fi
	fi
	if [ -n "$DEVELOPMENT_BUNDLE_ROOT" ] && [ -x "$DEVELOPMENT_BUNDLE_ROOT/redeven" ]; then
		stop_binary="$DEVELOPMENT_BUNDLE_ROOT/redeven"
	fi
	if [ ! -x "$stop_binary" ]; then
		ui_pkg_log "No managed Runtime is installed for this dev instance."
		return 0
	fi
	ui_pkg_log "Stopping the exact managed Runtime for instance $DEVELOPMENT_INSTANCE_ID via its verified process inventory."
	if [ "$DRY_RUN" -eq 1 ]; then
		print_command "$stop_binary" desktop-runtime-stop --runtime-root "$runtime_root" --state-root "$runtime_state_root" --grace-period "${STOP_TIMEOUT_SECONDS}s"
		return 0
	fi
	if ! "$stop_binary" desktop-runtime-stop --runtime-root "$runtime_root" --state-root "$runtime_state_root" --grace-period "${STOP_TIMEOUT_SECONDS}s"; then
		failed=1
	fi
	return "$failed"
}

manage_development_gateways() {
	local mode="$1" helper_status=0
	local build_args=()
	if [ -n "$DEVELOPMENT_BUILD_KEY" ]; then build_args=(--build-key "$DEVELOPMENT_BUILD_KEY" --source-identity "$DEVELOPMENT_SOURCE_IDENTITY"); fi
	if [ "$DRY_RUN" -eq 1 ]; then
		printf 'Would %s local Gateway services saved in %q using the current source tree.\n' "$mode" "$DEVELOPMENT_STATE_ROOT"
		return 0
	fi
	node "$SCRIPT_DIR/dev_desktop_gateways.mjs" --mode "$mode" \
		--state-root "$DEVELOPMENT_STATE_ROOT" --source-root "$ROOT_DIR" ${build_args[@]+"${build_args[@]}"} &
	SERVICE_HELPER_PID=$!
	wait "$SERVICE_HELPER_PID" || helper_status=$?
	if [ "$mode" = start ] && [ "$SHUTDOWN_REQUESTED" -eq 1 ]; then
		kill -TERM "$SERVICE_HELPER_PID" >/dev/null 2>&1 || true
		wait "$SERVICE_HELPER_PID" || true
		helper_status="$SHUTDOWN_EXIT_STATUS"
	fi
	SERVICE_HELPER_PID=""
	return "$helper_status"
}

ensure_port_available() {
  local label="$1" port="$2" allow_current_runtime="$3" pid
  if debug_port_disabled "$port"; then
    return 0
  fi
  if ! command -v lsof >/dev/null 2>&1; then
    ui_pkg_die "lsof is required to verify that the $label port is available"
  fi
  while IFS= read -r pid; do
    [ -n "$pid" ] || continue
    if [ "$allow_current_runtime" -eq 1 ] && process_is_current_development_runtime "$pid"; then
      ui_pkg_log "$label port $port is owned by this checkout's runtime (pid $pid); Desktop will reuse that owner."
      continue
    fi
    ui_pkg_die "$label port $port is already in use by pid $pid; choose an unused development port"
  done < <(lsof -nP -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null | sort -u || true)
}

verify_development_ports() {
  local local_ui_port="${LOCAL_UI_BIND##*:}"
  ensure_port_available "Local UI" "$local_ui_port" 1
  ensure_port_available "CDP" "$REMOTE_DEBUGGING_PORT" 0
  ensure_port_available "main-process inspector" "$INSPECT_PORT" 0
}

pid_exists() {
  local pid="$1"
  kill -0 "$pid" >/dev/null 2>&1
}

any_pid_exists() {
  local pid
  for pid in "$@"; do
    if pid_exists "$pid"; then
      return 0
    fi
  done
  return 1
}

terminate_collected_pids() {
  local label="$1"
  local pid
  local forced=()
  local deadline

  if [ "${#COLLECTED_PIDS[@]}" -eq 0 ]; then
    ui_pkg_log "No existing $label processes found."
    return 0
  fi

  ui_pkg_log "Stopping $label processes: ${COLLECTED_PIDS[*]}"
  if [ "$DRY_RUN" -eq 1 ]; then
    return 0
  fi

  for pid in "${COLLECTED_PIDS[@]}"; do
    kill -TERM "$pid" >/dev/null 2>&1 || true
  done

  deadline=$((SECONDS + STOP_TIMEOUT_SECONDS))
  while [ "$SECONDS" -lt "$deadline" ]; do
    if ! any_pid_exists "${COLLECTED_PIDS[@]}"; then
      return 0
    fi
    sleep 0.2
  done

  for pid in "${COLLECTED_PIDS[@]}"; do
    if pid_exists "$pid"; then
      forced+=("$pid")
    fi
  done

  if [ "${#forced[@]}" -gt 0 ]; then
    ui_pkg_log "Force-stopping $label processes: ${forced[*]}"
    for pid in "${forced[@]}"; do
      kill -KILL "$pid" >/dev/null 2>&1 || true
    done
  fi
}

request_shutdown() {
  local signal="$1"
  SHUTDOWN_REQUESTED=1
  if [ "$SHUTDOWN_EXIT_STATUS" -eq 0 ]; then
    case "$signal" in
      INT) SHUTDOWN_EXIT_STATUS=130 ;;
      TERM) SHUTDOWN_EXIT_STATUS=143 ;;
    esac
  fi
  ui_pkg_log "Received SIG$signal; stopping this development Desktop session..."
  if [ -n "$DESKTOP_PID" ] && pid_exists "$DESKTOP_PID"; then
    kill -TERM "$DESKTOP_PID" >/dev/null 2>&1 || true
  fi
  if [ -n "$BUILD_HELPER_PID" ]; then
    kill -TERM "$BUILD_HELPER_PID" >/dev/null 2>&1 || true
  fi
  if [ -n "$SERVICE_HELPER_PID" ]; then
    kill -TERM "$SERVICE_HELPER_PID" >/dev/null 2>&1 || true
  fi
}

cleanup_development_session() {
  local status="$?"
  if [ "$CLEANUP_RUNNING" -eq 1 ]; then
    exit "$status"
  fi
  CLEANUP_RUNNING=1
  trap - EXIT INT TERM

  if [ "$DEVELOPMENT_SERVICES_OWNED" -eq 1 ]; then
    reset_collected_pids
    collect_desktop_pids
    if [ -n "$DESKTOP_PID" ]; then
      add_pid "$DESKTOP_PID"
    fi
    terminate_collected_pids "Redeven Desktop session"
    if ! stop_current_instance_runtime; then
      ui_pkg_log "Failed to stop the development Runtime during session cleanup; inspect the Runtime process inventory before retrying."
      status=1
    fi
    if ! manage_development_gateways stop; then
      ui_pkg_log "Failed to stop development Gateways; retry with --stop-only."
      status=1
    fi
  fi

  release_development_port_lock
  if [ "$SHUTDOWN_EXIT_STATUS" -ne 0 ]; then
    status="$SHUTDOWN_EXIT_STATUS"
  fi
  exit "$status"
}

stop_existing_processes() {
  if [ "$STOP_EXISTING" -ne 1 ]; then
    ui_pkg_log "Skipping existing process shutdown."
    return 0
  fi

  ui_pkg_log "Stopping existing Redeven Desktop processes owned by this checkout before launch..."
  collect_desktop_pids
  terminate_collected_pids "Redeven Desktop"
	if [ "$STOP_ONLY" -eq 1 ]; then
		stop_current_instance_runtime
		manage_development_gateways stop
  fi
}

log_development_configuration() {
	ui_pkg_log "Development checkout owner: $DEVELOPMENT_OWNER ($ROOT_DIR)"
	ui_pkg_log "Development instance identity: $DEVELOPMENT_INSTANCE_ID"
  ui_pkg_log "Development state root: $DEVELOPMENT_STATE_ROOT"
	ui_pkg_log "Development user data root: $REDEVEN_DESKTOP_USER_DATA_ROOT"
	ui_pkg_log "Development cache root: $REDEVEN_DESKTOP_CACHE_ROOT"
	ui_pkg_log "Development temp root: $REDEVEN_DESKTOP_TEMP_ROOT"
	ui_pkg_log "Development immutable bundle root: $DEVELOPMENT_STATE_ROOT/desktop/bundles"
  if [ -n "$LOCAL_UI_BIND" ]; then
    ui_pkg_log "Runtime bind override (not yet listening): $LOCAL_UI_BIND"
  else
    ui_pkg_log "Runtime access: saved configuration; connection address is reported after startup"
  fi
  if debug_port_disabled "$REMOTE_DEBUGGING_PORT"; then
    ui_pkg_log "Development CDP port: disabled"
  else
    ui_pkg_log "Development CDP port: $REMOTE_DEBUGGING_PORT"
  fi
  if debug_port_disabled "$INSPECT_PORT"; then
    ui_pkg_log "Development inspect port: disabled"
  else
    ui_pkg_log "Development inspect port: $INSPECT_PORT"
  fi
  ui_pkg_log "Development runtime owner scope: checkout=$ROOT_DIR state-root=$DEVELOPMENT_STATE_ROOT"
  ui_pkg_log "The isolated profile does not copy providers, secrets, or databases. Configure a Provider in this development profile before using Redi."
  ui_pkg_log "Development credentials use a profile-local key. Existing Keychain credentials open a recovery screen; migration requires an explicit action."
}

ensure_desktop_workspace() {
  if [ ! -f "$DESKTOP_DIR/package.json" ]; then
    ui_pkg_die "desktop workspace not found: $DESKTOP_DIR"
  fi
  if ! command -v npm >/dev/null 2>&1; then
    ui_pkg_die "npm not found (install Node.js 26.x)"
  fi
}

prepare_build_proxy() {
  [ "$DRY_RUN" -eq 0 ] || return 0
  local settings entry name
  settings=$(node "$SCRIPT_DIR/dev_desktop_build_proxy.mjs") || return $?
  [ -n "$settings" ] || return 0
  while IFS= read -r entry; do
    name=${entry%%=*}
    export "$entry"
    BUILD_PROXY_VARIABLES+=("$name")
  done <<< "$settings"
  ui_pkg_log "Build downloads: using macOS system proxy settings (preparation only)."
}

restore_build_proxy() {
  local name
  if [ "${#BUILD_PROXY_VARIABLES[@]}" -gt 0 ]; then
    for name in "${BUILD_PROXY_VARIABLES[@]}"; do unset "$name"; done
    BUILD_PROXY_VARIABLES=()
  fi
}

ensure_desktop_dependencies() {
  if [ "$DRY_RUN" -eq 1 ]; then
    return 0
  fi

  (
    cd "$DESKTOP_DIR"
    ui_pkg_ensure_dependencies "$DESKTOP_DIR"
    ui_pkg_ensure_dependencies "$ROOT_DIR/internal/envapp/ui_src"
    ui_pkg_ensure_dependencies "$ROOT_DIR/internal/codeapp/ui_src"
    if ! node -e 'require.resolve("electron")' >/dev/null 2>&1; then
      REDEVEN_AGENT_FORCE_INSTALL=1 ui_pkg_ensure_dependencies "$DESKTOP_DIR"
    fi
    # Resolve lazy Electron downloads before fingerprinting dependencies.
    local electron_binary
    electron_binary=$(ui_pkg_electron_binary "$DESKTOP_DIR")
    [ -x "$electron_binary" ] || ui_pkg_die "Electron executable is unavailable: $electron_binary"
  )
}

prepare_instance_bundle_snapshot() {
	local source_identity="$1"
	local component_keys="$2" before_context="$3" preparation_start="$4" phase_start
	DEVELOPMENT_DESKTOP_DIGEST=''
	local snapshots_root build_root working_bundle manifest_digest snapshot_root
	snapshots_root="$DEVELOPMENT_STATE_ROOT/desktop/bundles"
	mkdir -p "$snapshots_root"
	build_root="$(mktemp -d "$snapshots_root/.build.XXXXXX")"
	working_bundle="$build_root/bundle"
	local build_status=0
	local tasks=(--task Runtime npm run prepare:bundled-runtime)
	if [ -n "$component_keys" ]; then
		DEVELOPMENT_DESKTOP_DIGEST=$(node "$SCRIPT_DIR/dev_desktop_build_cache.mjs" reuse "$ROOT_DIR" "$DEVELOPMENT_STATE_ROOT" "$component_keys" desktop)
	fi
	if [ -n "$DEVELOPMENT_DESKTOP_DIGEST" ]; then
		ui_pkg_log 'Reusing verified Desktop renderer build.'
	else
		tasks=(--task Desktop sh -ec 'rm -rf -- dist && exec npm run build' "${tasks[@]}")
	fi
	REDEVEN_DESKTOP_BUNDLE_OUTPUT_DIR="$working_bundle" \
		npm_config_update_notifier=false \
		REDEVEN_DESKTOP_BUNDLE_PROVENANCE=development_bundle \
		REDEVEN_DEV_SOURCE_IDENTITY="$source_identity" REDEVEN_DEV_COMPONENT_KEYS="$component_keys" REDEVEN_DEV_FORCE_BUILD="$REBUILD" \
		REDEVEN_DEV_EMBED_RECEIPT="$build_root/embeds.json" \
		node "$SCRIPT_DIR/run_parallel_builds.mjs" "${tasks[@]}" &
	BUILD_HELPER_PID=$!
	wait "$BUILD_HELPER_PID" || build_status=$?
	if [ "$SHUTDOWN_REQUESTED" -eq 1 ]; then
		kill -TERM "$BUILD_HELPER_PID" >/dev/null 2>&1 || true
		wait "$BUILD_HELPER_PID" || true
		build_status="$SHUTDOWN_EXIT_STATUS"
	fi
	BUILD_HELPER_PID=""
	if [ "$build_status" -ne 0 ]; then
		rm -rf "$build_root"
		return "$build_status"
	fi
	ui_pkg_log "Parallel Desktop and Runtime preparation: $((SECONDS - preparation_start))s"
	phase_start=$SECONDS
	ui_pkg_log "Rechecking build inputs before publishing the snapshot..."
	if ! after_context=$(node "$SCRIPT_DIR/dev_desktop_build_cache.mjs" capture "$ROOT_DIR" "$DEVELOPMENT_STATE_ROOT" "$before_context") ||
		! node "$SCRIPT_DIR/dev_desktop_build_cache.mjs" compare "$ROOT_DIR" "$DEVELOPMENT_STATE_ROOT" "$before_context" "$after_context"; then
		rm -rf "$build_root"
		return 1
	fi
	ui_pkg_log "Build input recheck: $((SECONDS - phase_start))s"
	manifest_digest="$(shasum -a 256 "$working_bundle/desktop-bundle-manifest.json" | awk '{print $1}')"
	DEVELOPMENT_EMBED_DIGEST=''
	if [ -f "$build_root/embeds.json" ]; then
		DEVELOPMENT_EMBED_DIGEST=$(cat "$build_root/embeds.json")
		rm "$build_root/embeds.json"
	fi
	snapshot_root="$snapshots_root/$manifest_digest"
	if [ -e "$snapshot_root" ]; then
		if ! node "$SCRIPT_DIR/dev_desktop_build_cache.mjs" same-snapshot "$working_bundle" "$snapshot_root"; then
			rm -rf "$build_root"
			ui_pkg_die "development bundle snapshot digest collision at $snapshot_root"
		fi
		rm -rf "$build_root"
	else
		mv "$working_bundle" "$snapshot_root"
		chmod -R a-w "$snapshot_root"
		rmdir "$build_root"
	fi
	DEVELOPMENT_BUNDLE_ROOT="$snapshot_root"
	ui_pkg_log "Development bundle snapshot: $snapshot_root"
	ui_pkg_log "Development bundle manifest SHA-256: $manifest_digest"
}

prune_instance_bundles() {
	local snapshot_root="$DEVELOPMENT_BUNDLE_ROOT"
	if ! node "$SCRIPT_DIR/prune_dev_desktop_bundles.mjs" \
		--state-root "$DEVELOPMENT_STATE_ROOT" --current-bundle "$snapshot_root"; then
		ui_pkg_log "WARNING: development bundle cleanup was incomplete; older bundles may still occupy disk space."
	fi
}

start_desktop() {
	local electron_binary cmd previous_dir desktop_status
  local ssh_runtime_release_tag

  ui_pkg_log "Starting Redeven Desktop from the current checkout..."
  ui_pkg_log "ROOT_DIR: $ROOT_DIR"
  ui_pkg_log "DESKTOP_DIR: $DESKTOP_DIR"
  ui_pkg_log "Env App Plugin UI: enabled for development"
  ssh_runtime_release_tag="$(resolve_ssh_runtime_release_tag)"
  if [ -n "$ssh_runtime_release_tag" ]; then
    ui_pkg_log "SSH runtime release tag: $ssh_runtime_release_tag"
  else
    ui_pkg_log "SSH runtime release tag: unset"
    ui_pkg_log "Set REDEVEN_DESKTOP_SSH_RUNTIME_RELEASE_TAG to test SSH Host bootstrap."
  fi
  if is_enabled "$OPEN_DEVTOOLS"; then
    ui_pkg_log "DevTools: enabled"
  else
    ui_pkg_log "DevTools: disabled"
  fi
  if electron_args_include_switch "--remote-debugging-port"; then
    ui_pkg_log "CDP remote debugging: configured by explicit Electron args"
  elif debug_port_disabled "$REMOTE_DEBUGGING_PORT"; then
    ui_pkg_log "CDP remote debugging: disabled"
  else
    ui_pkg_log "CDP remote debugging: http://127.0.0.1:$REMOTE_DEBUGGING_PORT/json/version"
  fi
  if electron_args_include_inspect_switch; then
    ui_pkg_log "Main-process inspector: configured by explicit Electron args"
  elif debug_port_disabled "$INSPECT_PORT"; then
    ui_pkg_log "Main-process inspector: disabled"
  else
    ui_pkg_log "Main-process inspector: 127.0.0.1:$INSPECT_PORT"
  fi

  if [ "$DRY_RUN" -eq 0 ]; then
    export REDEVEN_DESKTOP_OPEN_DEVTOOLS="$OPEN_DEVTOOLS"
    export REDEVEN_DESKTOP_AUTO_START_RUNTIME="${REDEVEN_DESKTOP_AUTO_START_RUNTIME:-1}"
    export REDEVEN_STATE_ROOT="$DEVELOPMENT_STATE_ROOT"
    export REDEVEN_DESKTOP_LOCAL_UI_BIND="$LOCAL_UI_BIND"
    if [ -n "$ssh_runtime_release_tag" ]; then
      export REDEVEN_DESKTOP_SSH_RUNTIME_RELEASE_TAG="$ssh_runtime_release_tag"
      export REDEVEN_DESKTOP_BUNDLE_VERSION="${REDEVEN_DESKTOP_BUNDLE_VERSION:-$ssh_runtime_release_tag}"
    fi
    export REDEVEN_DESKTOP_BUNDLE_COMMIT="${REDEVEN_DESKTOP_BUNDLE_COMMIT:-$(git -C "$ROOT_DIR" rev-parse --short=12 HEAD)}"
    export REDEVEN_DESKTOP_SSH_RUNTIME_SOURCE_ROOT="${REDEVEN_DESKTOP_SSH_RUNTIME_SOURCE_ROOT:-$ROOT_DIR}"
    local source_identity

    previous_dir="$PWD"
    cd "$DESKTOP_DIR"
    local cache_context cached_bundle after_context phase_start
    export REDEVEN_ASSET_BUILD_PROFILE=development
    export REDEVEN_REDEVPLUGIN_BUILD_CACHE="$DEVELOPMENT_STATE_ROOT/desktop/build-cache/redevplugin"
    # Explicit force-install has already prepared all three packages once.
    if [ "${REDEVEN_AGENT_FORCE_INSTALL:-}" = 1 ]; then REBUILD=1; fi
    unset REDEVEN_AGENT_FORCE_INSTALL
    phase_start=$SECONDS
    local capture_mode=''
    if [ "$REBUILD" -eq 1 ]; then capture_mode=force; fi
    ui_pkg_log "Checking source, dependencies and toolchains..."
    cache_context=$(node "$SCRIPT_DIR/dev_desktop_build_cache.mjs" capture "$ROOT_DIR" "$DEVELOPMENT_STATE_ROOT" "$capture_mode")
    source_identity=$(node "$SCRIPT_DIR/dev_desktop_build_cache.mjs" source "$ROOT_DIR" "$DEVELOPMENT_STATE_ROOT" "$cache_context")
    DEVELOPMENT_SOURCE_IDENTITY="$source_identity"
    ui_pkg_log "Build input verification: $((SECONDS - phase_start))s"
    cached_bundle=""
    if [ "$REBUILD" -eq 0 ]; then
      phase_start=$SECONDS
      cached_bundle=$(node "$SCRIPT_DIR/dev_desktop_build_cache.mjs" lookup "$ROOT_DIR" "$DEVELOPMENT_STATE_ROOT" "$cache_context")
      ui_pkg_log "Cached output verification: $((SECONDS - phase_start))s"
    else
      ui_pkg_log "Rebuild requested; preparing current source."
    fi
    if [ -n "$cached_bundle" ]; then
      DEVELOPMENT_BUNDLE_ROOT="$cached_bundle"
      ui_pkg_log "Reusing verified Desktop and Runtime build: $cached_bundle"
    else
      phase_start=$SECONDS
      local component_keys=''
      if [ "$REBUILD" -eq 0 ]; then
        component_keys=$(node "$SCRIPT_DIR/dev_desktop_build_cache.mjs" component-keys "$ROOT_DIR" "$DEVELOPMENT_STATE_ROOT" "$cache_context")
      fi
      prepare_instance_bundle_snapshot "$source_identity" "$component_keys" "$cache_context" "$phase_start"
      phase_start=$SECONDS
      node "$SCRIPT_DIR/dev_desktop_build_cache.mjs" record "$ROOT_DIR" "$DEVELOPMENT_STATE_ROOT" "$after_context" "$DEVELOPMENT_BUNDLE_ROOT" "$DEVELOPMENT_EMBED_DIGEST" "$DEVELOPMENT_DESKTOP_DIGEST"
      ui_pkg_log "Build output verification and recording: $((SECONDS - phase_start))s"
      cache_context="$after_context"
    fi
    export REDEVEN_DESKTOP_BUNDLED_RUNTIME_ROOT="$DEVELOPMENT_BUNDLE_ROOT"
    printf '%s\n' "$DEVELOPMENT_BUNDLE_ROOT" > "$DEVELOPMENT_STATE_ROOT/desktop/dev-runtime-bundle-v1"
    DEVELOPMENT_BUILD_KEY=$(node "$SCRIPT_DIR/dev_desktop_build_cache.mjs" key "$ROOT_DIR" "$DEVELOPMENT_STATE_ROOT" "$cache_context")
    prune_instance_bundles
    cd "$previous_dir"
    [ "$SHUTDOWN_REQUESTED" -eq 0 ] || return "$SHUTDOWN_EXIT_STATUS"
  fi

  # Asset builds may reinstall Desktop dependencies; resolve the final package.
  electron_binary="$(ui_pkg_electron_binary "$DESKTOP_DIR")"
  [ -x "$electron_binary" ] || ui_pkg_die "Electron executable is unavailable: $electron_binary"
  restore_build_proxy
  cmd=("$electron_binary")
  if [ "${#ELECTRON_DEBUG_ARGS[@]}" -gt 0 ]; then
    cmd+=("${ELECTRON_DEBUG_ARGS[@]}")
  fi
	cmd+=("--redeven-dev-instance=$DEVELOPMENT_INSTANCE_ID" "$DESKTOP_DIR")
  if [ "${#ELECTRON_ARGS[@]}" -gt 0 ]; then
    cmd+=("${ELECTRON_ARGS[@]}")
  fi

  if [ "$DRY_RUN" -eq 1 ]; then
    printf 'Would verify current source, dependencies, toolchains and cached output integrity (force rebuild: %s).\n' "$REBUILD"
    printf 'Would build Desktop and Runtime concurrently in %q on cache miss.\n' "$DESKTOP_DIR"
		printf 'Would build an immutable development bundle snapshot below %q\n' "$DEVELOPMENT_STATE_ROOT/desktop/bundles"
		printf 'Would retain the three newest bundles, the selected bundle, and bundles referenced by running processes.\n'
    printf 'Would run in %q: ' "$DESKTOP_DIR"
    print_command "${cmd[@]}"
    return 0
  fi

  DEVELOPMENT_SERVICES_OWNED=1
  if [ -z "${REDEVEN_CLOUD_PLUGIN_INGRESS_DIR:-}" ]; then
    local plugin_ingress
    if plugin_ingress=$(node "$SCRIPT_DIR/dev_desktop_cloud_plugin_ingress.mjs" "$DEVELOPMENT_STATE_ROOT"); then
      export REDEVEN_CLOUD_PLUGIN_INGRESS_DIR="$plugin_ingress"
    else
      ui_pkg_log "Cloud plugin HTTPS preparation failed. Check the development mkcert CA and restart Desktop."
    fi
  fi
  local gateway_start=$SECONDS
  manage_development_gateways start
  ui_pkg_log "Local Gateway preparation: $((SECONDS - gateway_start))s"
  node "$SCRIPT_DIR/source_build_identity.mjs" verify "$ROOT_DIR" "$source_identity"
  stop_current_instance_runtime
  ui_pkg_log "Desktop preparation complete: ${SECONDS}s; opening the window."
  [ "$SHUTDOWN_REQUESTED" -eq 0 ] || return "$SHUTDOWN_EXIT_STATUS"

  mkdir -p "$(dirname -- "$DEVELOPMENT_DESKTOP_PID_FILE")"
  if [ "$(uname -s)" = Darwin ]; then
    local launch_paths launcher development_app
    phase_start=$SECONDS
    launch_paths=$(node "$SCRIPT_DIR/dev_desktop_macos.mjs" "$electron_binary" "$DEVELOPMENT_STATE_ROOT" "$DEVELOPMENT_INSTANCE_ID" "$DESKTOP_DIR")
    launcher=$(printf '%s\n' "$launch_paths" | sed -n '1p')
    development_app=$(printf '%s\n' "$launch_paths" | sed -n '2p')
    ui_pkg_log "macOS application preparation: $((SECONDS - phase_start))s. Launching Electron at ${SECONDS}s."
    record_development_handoff
    "$launcher" "$development_app" "$DEVELOPMENT_DESKTOP_PID_FILE" "${cmd[@]:1}" &
    DESKTOP_PID=$!
    desktop_status=0
    wait "$DESKTOP_PID" || desktop_status=$?
    DESKTOP_PID=""
    return "$desktop_status"
  fi
  record_development_handoff
  (
    cd "$DESKTOP_DIR"
    exec env REDEVEN_DESKTOP_PID_FILE="$DEVELOPMENT_DESKTOP_PID_FILE" sh -c '
      set -eu
      pid_file=$REDEVEN_DESKTOP_PID_FILE
      temporary_pid_file="${pid_file}.tmp.$$"
      (umask 077; printf "%s\n" "$$" > "$temporary_pid_file")
      mv "$temporary_pid_file" "$pid_file"
      exec "$@"
    ' redeven-dev-desktop "${cmd[@]}"
  ) &
  DESKTOP_PID=$!
  desktop_status=0
  wait "$DESKTOP_PID" || desktop_status=$?
  DESKTOP_PID=""
  return "$desktop_status"
}

parse_args() {
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --rebuild)
        REBUILD=1
        shift 1
        ;;
      --relocate-storage)
        RELOCATE_STORAGE=1
        shift 1
        ;;
      --no-devtools)
        OPEN_DEVTOOLS=0
        shift 1
        ;;
      --no-stop)
        STOP_EXISTING=0
        shift 1
        ;;
      --stop-only)
        STOP_ONLY=1
        shift 1
        ;;
      --stop-runtimes)
        shift 1
        ;;
      --stop-timeout)
        if [ "$#" -lt 2 ]; then
          die_usage "--stop-timeout requires a value"
        fi
        STOP_TIMEOUT_SECONDS="$2"
        shift 2
        ;;
      --remote-debugging-port)
        if [ "$#" -lt 2 ]; then
          die_usage "--remote-debugging-port requires a value"
        fi
		REMOTE_DEBUGGING_PORT="$2"
		PORTS_EXPLICIT=1
        shift 2
        ;;
      --inspect-port)
        if [ "$#" -lt 2 ]; then
          die_usage "--inspect-port requires a value"
        fi
		INSPECT_PORT="$2"
		PORTS_EXPLICIT=1
        shift 2
        ;;
      --dry-run)
        DRY_RUN=1
        shift 1
        ;;
      -h|--help)
        usage
        exit 0
        ;;
      --)
        shift 1
        ELECTRON_ARGS=("$@")
        break
        ;;
      *)
        ELECTRON_ARGS+=("$1")
        shift 1
        ;;
    esac
  done
}

check_development_plugin_storage() {
  [ "$STOP_ONLY" -eq 0 ] || return 0
  if [ "$RELOCATE_STORAGE" -eq 1 ]; then
    [ "$STOP_EXISTING" -eq 1 ] || die_usage "--relocate-storage cannot be combined with --no-stop"
    # Reject an impossible recovery before interrupting an existing session.
    # Apply revalidates these opaque bytes under the offline ownership locks.
    if [ "$DRY_RUN" -eq 0 ] && [ -e "$DEVELOPMENT_STATE_ROOT/local-environment" ]; then
      python3 "$SCRIPT_DIR/relocate_environment_storage.py" \
        --state-dir "$DEVELOPMENT_STATE_ROOT/local-environment" >/dev/null
    fi
    return 0
  fi
  [ "$DRY_RUN" -eq 0 ] || return 0
  python3 "$SCRIPT_DIR/relocate_prerelease_storage.py" \
    --state-dir "$DEVELOPMENT_STATE_ROOT/local-environment" --check-plugins
}

relocate_development_storage() {
  [ "$RELOCATE_STORAGE" -eq 1 ] || return 0
  if [ "$DRY_RUN" -eq 1 ]; then
    ui_pkg_log "Would stop this profile's Runtime and relocate retained storage offline: $DEVELOPMENT_STATE_ROOT/local-environment"
    return 0
  fi
  [ -d "$DEVELOPMENT_STATE_ROOT/local-environment" ] || return 0
  stop_current_instance_runtime
  python3 "$SCRIPT_DIR/relocate_environment_storage.py" \
    --state-dir "$DEVELOPMENT_STATE_ROOT/local-environment" --apply
  python3 "$SCRIPT_DIR/relocate_prerelease_storage.py" \
    --state-dir "$DEVELOPMENT_STATE_ROOT/local-environment" --check-plugins
}

prepare_desktop_access_signing() {
  [ "$STOP_ONLY" -eq 0 ] || return 0
  [ "$(uname -s)" = Darwin ] || return 0
  if [ "$DRY_RUN" -eq 1 ]; then
    printf 'Would resolve and verify the desktop access signing certificate before stopping services.\n'
    return 0
  fi
  local signing_identity
  signing_identity=$(node "$SCRIPT_DIR/desktop_access_signing.mjs") || return $?
  export REDEVEN_DESKTOP_ACCESS_SIGNING_IDENTITY="$signing_identity"
  ui_pkg_log "Desktop access signing certificate: $signing_identity"
}

record_development_handoff() {
  REDEVEN_DEV_HANDOFF_MS=$(node -p 'Date.now()')
  export REDEVEN_DEV_STARTED_MS REDEVEN_DEV_HANDOFF_MS
  ui_pkg_log "Window startup timings: $DEVELOPMENT_STATE_ROOT/desktop/dev-startup.json"
}

main() {
  parse_args "$@"
  ui_pkg_require_node_26 "$ROOT_DIR"
  REDEVEN_DEV_STARTED_MS=$(node -p 'Date.now() - Math.round(process.uptime() * 1000)')
	resolve_development_state_root
	validate_stop_timeout
  [ "$RELOCATE_STORAGE" -eq 0 ] || [ "$STOP_ONLY" -eq 0 ] || die_usage "--relocate-storage cannot be combined with --stop-only"
  check_development_plugin_storage
  prepare_desktop_access_signing
	stop_existing_processes
  relocate_development_storage
	allocate_development_ports
	validate_debug_port "--remote-debugging-port" "$REMOTE_DEBUGGING_PORT"
	validate_debug_port "--inspect-port" "$INSPECT_PORT"
	validate_local_ui_bind
	build_electron_debug_args
	log_development_configuration
  if [ "$STOP_ONLY" -eq 1 ]; then
    return 0
  fi
  if [ "$STOP_EXISTING" -eq 0 ]; then
    collect_desktop_pids
    [ "${#COLLECTED_PIDS[@]}" -eq 0 ] || ui_pkg_die "This development Desktop is still running; stop it before starting another session."
  fi
  verify_development_ports
  ensure_desktop_workspace
  prepare_build_proxy
  local dependency_start=$SECONDS
  ensure_desktop_dependencies
  ui_pkg_log "Dependency preparation: $((SECONDS - dependency_start))s"
  start_desktop
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  trap 'request_shutdown INT' INT
  trap 'request_shutdown TERM' TERM
  trap cleanup_development_session EXIT
  main "$@"
fi
