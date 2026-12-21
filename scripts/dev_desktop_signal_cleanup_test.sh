#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)
ROOT_DIR=$(cd -- "$SCRIPT_DIR/.." &> /dev/null && pwd)
if [ "${FAKE_SESSION_CASE:-}" = "" ]; then
  for session_case in interrupt terminate normal system-proxy electron-download electron-reinstall gateway-failure gateway-interrupt source-drift cache-hit build-failure build-interrupt storage-blocked storage-relocate storage-no-stop storage-stop-only storage-linked signing-unavailable; do
    FAKE_SESSION_CASE="$session_case" "$0"
  done
  exit 0
fi
TEST_ROOT=$(mktemp -d "${TMPDIR:-/tmp}/redeven-desktop-signal.XXXXXX")
TEST_ROOT=$(cd "$TEST_ROOT" && pwd -P)
FAKE_CHECKOUT="$TEST_ROOT/redeven-signal-fixture"
FAKE_DESKTOP="$FAKE_CHECKOUT/desktop"
FAKE_SCRIPTS="$FAKE_CHECKOUT/scripts"
FAKE_BIN="$TEST_ROOT/bin"
TEST_HOME="$TEST_ROOT/home"
STATE_ROOT="$TEST_ROOT/state"
FAKE_ELECTRON_STARTED="$TEST_ROOT/electron-started"
FAKE_ELECTRON_STOPPED="$TEST_ROOT/electron-stopped"
FAKE_RUNTIME_STOPPED="$TEST_ROOT/runtime-stopped"
FAKE_GATEWAY_STOPPED="$TEST_ROOT/gateway-stopped"
FAKE_GATEWAY_PREPARING="$TEST_ROOT/gateway-preparing"
FAKE_BUILD_PID="$TEST_ROOT/build-pid"
FAKE_ELECTRON_PATH="$TEST_ROOT/fake Electron"
SESSION_PID=""

cleanup() {
  if [ -n "$SESSION_PID" ] && kill -0 "$SESSION_PID" >/dev/null 2>&1; then
    kill -TERM "$SESSION_PID" >/dev/null 2>&1 || true
    wait "$SESSION_PID" >/dev/null 2>&1 || true
  fi
  chmod -R u+w "$TEST_ROOT" 2>/dev/null || true
  rm -rf "$TEST_ROOT"
}
trap cleanup EXIT

mkdir -p "$FAKE_CHECKOUT/internal/envapp/ui_src/node_modules" "$FAKE_CHECKOUT/internal/codeapp/ui_src/node_modules" "$FAKE_DESKTOP/node_modules/electron" "$FAKE_SCRIPTS" "$FAKE_BIN" "$TEST_HOME"
cp "$ROOT_DIR/scripts/dev_desktop.sh" "$ROOT_DIR/scripts/ui_package_common.sh" "$ROOT_DIR/scripts/source_build_identity.mjs" "$FAKE_SCRIPTS/"
cp "$ROOT_DIR/scripts/prune_dev_desktop_bundles.mjs" "$ROOT_DIR/scripts/run_parallel_builds.mjs" "$FAKE_SCRIPTS/"
cp "$ROOT_DIR/scripts/dev_desktop_gateways.mjs" "$ROOT_DIR/scripts/relocate_prerelease_storage.py" "$ROOT_DIR/scripts/relocate_environment_storage.py" "$ROOT_DIR/scripts/relocate_automation_workspaces.py" "$ROOT_DIR/scripts/relocate_service_data.py" "$FAKE_SCRIPTS/"
cp "$ROOT_DIR/.node-version" "$FAKE_CHECKOUT/.node-version"
# Signing discovery is covered separately; this lifecycle fixture owns no keys.
cat > "$FAKE_SCRIPTS/desktop_access_signing.mjs" <<'JS'
if (process.env.FAKE_SESSION_CASE === 'signing-unavailable') { console.error('No valid Apple Development or Developer ID Application certificate is available.'); process.exit(1); }
console.log('A'.repeat(40));
JS
# Model the Launch Services supervisor while preserving the fake Electron PID.
cat > "$FAKE_SCRIPTS/dev_desktop_macos.mjs" <<'JS'
const fs = await import('node:fs'), path = await import('node:path');
const launcher = path.join(process.argv[3], 'fake-launch');
fs.writeFileSync(launcher, '#!/bin/bash\napp=$1; pid_file=$2; shift 2\nprintf "%s\\n" "$$" > "$pid_file"\ncd "${@: -1}" 2>/dev/null || true\nexec "$app" "$@"\n', {mode:0o700});
console.log(launcher); console.log(process.argv[2]);
JS
cat > "$FAKE_SCRIPTS/dev_desktop_build_proxy.mjs" <<'JS'
if (process.env.FAKE_SESSION_CASE === 'system-proxy') {
  console.log('https_proxy=http://127.0.0.1:1082');
  console.log('HTTPS_PROXY=http://127.0.0.1:1082');
  console.log('no_proxy=localhost,127.0.0.1,::1');
  console.log('NO_PROXY=localhost,127.0.0.1,::1');
}
JS
cat > "$FAKE_SCRIPTS/dev_desktop_build_cache.mjs" <<'JS'
import { captureSourceBuildIdentity } from './source_build_identity.mjs';
if (process.argv[2] === 'capture') console.log(JSON.stringify({source: captureSourceBuildIdentity(process.argv[3])}));
if (process.argv[2] === 'source') console.log(JSON.stringify(JSON.parse(process.argv[5]).source));
if (process.argv[2] === 'compare' && process.argv[5] !== process.argv[6]) throw Error('Source changed during build');
if (process.argv[2] === 'key') console.log('a'.repeat(64));
if (process.argv[2] === 'lookup' && process.env.FAKE_SESSION_CASE === 'cache-hit') {
  const fs = await import('node:fs'), path = await import('node:path'), crypto = await import('node:crypto');
  const manifest = '{"schema_version":1}';
  const root = path.join(process.env.REDEVEN_STATE_ROOT, 'desktop/bundles', crypto.createHash('sha256').update(manifest).digest('hex'));
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'desktop-bundle-manifest.json'), manifest);
  fs.writeFileSync(path.join(root, 'redeven'), '#!/bin/sh\nif [ "$1" = desktop-runtime-stop ]; then echo "$*" >> "$FAKE_RUNTIME_STOPPED"; fi\n', { mode: 0o700 });
  console.log(root);
}
JS

printf '%s\n' '{"name":"@floegence/redeven-desktop"}' > "$FAKE_DESKTOP/package.json"
cat > "$FAKE_DESKTOP/node_modules/electron/index.js" <<'JS'
if (process.env.FAKE_SESSION_CASE === 'system-proxy' && !require('node:fs').existsSync(process.env.FAKE_ELECTRON_PATH + '.proxy-prepared')) {
  if (process.env.https_proxy !== 'http://127.0.0.1:1082') throw new Error('missing macOS build proxy during dependency preparation');
  require('node:fs').writeFileSync(process.env.FAKE_ELECTRON_PATH + '.proxy-prepared', 'verified');
}
if (process.env.FAKE_SESSION_CASE === 'electron-download') {
  console.log('Downloading Electron binary...');
  require('node:child_process').spawnSync(process.execPath, ['-e', 'console.log("Electron installer output")'], { stdio: 'inherit' });
}
module.exports = process.env.FAKE_ELECTRON_PATH;
JS

printf '%s\n' \
  '#!/usr/bin/env bash' \
  'set -euo pipefail' \
  'if [ "$FAKE_SESSION_CASE" = system-proxy ]; then [ -z "${https_proxy+x}${HTTPS_PROXY+x}${no_proxy+x}${NO_PROXY+x}" ] || exit 91; fi' \
  'if [ "$FAKE_SESSION_CASE" = normal ]; then [ "${npm_config_update_notifier:-}" = true ] || exit 95; fi' \
  'if [ "$FAKE_SESSION_CASE" = storage-relocate ]; then [ -f "$FAKE_RUNTIME_STOPPED" ] && [ ! -e "$REDEVEN_STATE_ROOT/local-environment/control.sqlite" ] && [ -f "$REDEVEN_STATE_ROOT/local-environment/apps/plugins/platform/control.sqlite" ] || exit 94; fi' \
  'rm -f "$FAKE_RUNTIME_STOPPED"' \
  'printf "%s\\n" "$$" > "$FAKE_ELECTRON_STARTED"' \
  'on_signal() {' \
  '  printf "%s\\n" "$$" > "$FAKE_ELECTRON_STOPPED"' \
  '  exit 0' \
  '}' \
  'trap on_signal INT TERM' \
  'if [ "$FAKE_SESSION_CASE" = normal ] || [ "$FAKE_SESSION_CASE" = system-proxy ] || [ "$FAKE_SESSION_CASE" = electron-download ] || [ "$FAKE_SESSION_CASE" = electron-reinstall ] || [ "$FAKE_SESSION_CASE" = gateway-failure ] || [ "$FAKE_SESSION_CASE" = cache-hit ] || [ "$FAKE_SESSION_CASE" = storage-relocate ]; then sleep 0.2; exit 0; fi' \
  'while :; do sleep 0.05; done' > "$FAKE_ELECTRON_PATH"
chmod 700 "$FAKE_ELECTRON_PATH"

printf '%s\n' \
  '#!/usr/bin/env bash' \
  'set -euo pipefail' \
  'case "${1:-}:${2:-}" in' \
  '  run:build)' \
  '    [ "${npm_config_update_notifier:-}" = false ] || exit 96' \
  '    if [ "$FAKE_SESSION_CASE" = system-proxy ]; then [ "${https_proxy:-}" = http://127.0.0.1:1082 ] && [ "${NO_PROXY:-}" = localhost,127.0.0.1,::1 ] || exit 92; fi' \
  '    if [ "$FAKE_SESSION_CASE" = build-interrupt ]; then echo "$$" > "$FAKE_BUILD_PID"; while :; do sleep 0.05; done; fi' \
  '    if [ "$FAKE_SESSION_CASE" = cache-hit ] || [ "$FAKE_SESSION_CASE" = build-failure ]; then echo "unexpected or failed build" >&2; exit 23; fi' \
  '    if [ "$FAKE_SESSION_CASE" = source-drift ]; then printf "changed during Desktop build\n" >> "$PWD/package.json"; fi' \
  '    cp -R "$(dirname "$0")/desktop-dist" dist' \
  '    exit 0' \
  '    ;;' \
  '  run:prepare:bundled-runtime)' \
  '    if [ "$FAKE_SESSION_CASE" = system-proxy ]; then [ "${HTTPS_PROXY:-}" = http://127.0.0.1:1082 ] && [ -f "$FAKE_ELECTRON_PATH.proxy-prepared" ] || exit 93; fi' \
  '    if [ "$FAKE_SESSION_CASE" = electron-reinstall ]; then' \
  '      mv "$FAKE_ELECTRON_PATH" "$FAKE_ELECTRON_PATH.rebuilt"' \
  '      printf "module.exports = process.env.FAKE_ELECTRON_PATH + \".rebuilt\";\n" > node_modules/electron/index.js' \
  '    fi' \
  '    mkdir -p "$REDEVEN_DESKTOP_BUNDLE_OUTPUT_DIR"' \
  '    printf "%s\\n" "{\\"schema_version\\":1}" > "$REDEVEN_DESKTOP_BUNDLE_OUTPUT_DIR/desktop-bundle-manifest.json"' \
  '    printf "%s\\n" "#!/usr/bin/env bash" "if [ \"\${1:-}\" = desktop-runtime-stop ]; then printf \"%s %s\\n\" \"\$1\" \"\$*\" >> \"\$FAKE_RUNTIME_STOPPED\"; fi" > "$REDEVEN_DESKTOP_BUNDLE_OUTPUT_DIR/redeven"' \
  '    chmod 700 "$REDEVEN_DESKTOP_BUNDLE_OUTPUT_DIR/redeven"' \
  '    ;;' \
  'esac' > "$FAKE_BIN/npm"
chmod 700 "$FAKE_BIN/npm"

export FAKE_BUILD_PID FAKE_ELECTRON_PATH FAKE_ELECTRON_STARTED FAKE_ELECTRON_STOPPED FAKE_RUNTIME_STOPPED FAKE_GATEWAY_STOPPED FAKE_GATEWAY_PREPARING FAKE_SESSION_CASE
mkdir -p "$FAKE_DESKTOP/dist/main" "$STATE_ROOT/local-environment/gateway"
cat > "$FAKE_DESKTOP/dist/main/gatewayServiceHost.js" <<'JS'
const fs = require('node:fs/promises');
const path = require('node:path');
exports.ensureManagedGatewayServiceReady = async options => {
  if (process.env.FAKE_SESSION_CASE === 'system-proxy' && ['https_proxy', 'HTTPS_PROXY', 'no_proxy', 'NO_PROXY'].some(name => Object.hasOwn(process.env, name))) throw new Error('Build proxy leaked into Gateway preparation');
  if (options.forceUpdate === true) throw new Error('Development startup must reuse compatible Gateway installations');
  if (options.targetCommit !== process.env.REDEVEN_DESKTOP_BUNDLE_COMMIT) throw new Error('Gateway installation target does not match the current Desktop build');
  const binary = path.join(options.stateRoot, 'managed/bin/redeven-gateway');
  await fs.mkdir(path.dirname(binary), { recursive: true });
  await fs.writeFile(binary, '#!/usr/bin/env node\nrequire("node:fs").writeFileSync(process.env.FAKE_GATEWAY_STOPPED, process.argv.slice(2).join(" "));\n', { mode: 0o700 });
  if (process.env.FAKE_SESSION_CASE === 'gateway-failure') throw new Error('Gateway startup failed');
  if (process.env.FAKE_SESSION_CASE === 'gateway-interrupt') {
    await fs.writeFile(process.env.FAKE_GATEWAY_PREPARING, 'ready');
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 30_000);
      options.signal.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('Preparation canceled')); }, { once: true });
    });
  }
};
exports.gatewayStartupFailureMessage = error => error.message;
JS
printf '%s\n' 'exports.DefaultDesktopSSHTransportManager = class { async dispose() {} };' > "$FAKE_DESKTOP/dist/main/sshTransportManager.js"
node -e 'require("node:fs").writeFileSync(process.argv[1], JSON.stringify({ schema_version: 5, gateways: [{ connection_id: "fixture", local_enabled: true, connection: { kind: "local_host", runtime_root: process.argv[2] } }] }))' \
  "$STATE_ROOT/local-environment/gateway/gateways.json" "$STATE_ROOT"
node --input-type=module - "$STATE_ROOT" <<'JS'
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
for (let i = 0; i < 6; i++) {
  const manifest = JSON.stringify({ schema_version: 1, old_bundle: i });
  const path = join(process.argv[2], 'desktop/bundles', createHash('sha256').update(manifest).digest('hex'));
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, 'desktop-bundle-manifest.json'), manifest);
  chmodSync(path, 0o500);
  utimesSync(path, i + 1, i + 1);
}
JS
export PATH="$FAKE_BIN:$PATH"
cp -R "$FAKE_DESKTOP/dist" "$FAKE_BIN/desktop-dist"
cat > "$FAKE_BIN/ps" <<'SH'
#!/bin/sh
if [ "$*" = 'axeww -o pid=,command=' ] && [ -n "${REDEVEN_DEV_BUNDLE_INVENTORY:-}" ]; then
  printf '%s fixture REDEVEN_DEV_BUNDLE_INVENTORY=%s\n' "$$" "$REDEVEN_DEV_BUNDLE_INVENTORY"
else
  exec /bin/ps "$@"
fi
SH
chmod +x "$FAKE_BIN/ps"
printf '%s\n' 'desktop/node_modules/' 'desktop/dist/' > "$FAKE_CHECKOUT/.gitignore"
git -C "$FAKE_CHECKOUT" init -q
git -C "$FAKE_CHECKOUT" config user.name 'Development fixture'
git -C "$FAKE_CHECKOUT" config user.email 'development@example.invalid'
git -C "$FAKE_CHECKOUT" add .
git -C "$FAKE_CHECKOUT" commit -qm 'fixture'
export HOME="$TEST_HOME"
export FLOEGENCE_TEST_RUN_DIR="$TEST_ROOT"
export REDEVEN_STATE_ROOT="$STATE_ROOT"
export REDEVEN_DESKTOP_BUNDLE_COMMIT="$(git -C "$FAKE_CHECKOUT" rev-parse --short=12 HEAD)"
export REDEVEN_DESKTOP_LOCAL_UI_BIND="localhost:32140"
export REDEVEN_DESKTOP_REMOTE_DEBUGGING_PORT=0
export REDEVEN_DESKTOP_INSPECT_PORT=0
export npm_config_update_notifier=true
if [ "$FAKE_SESSION_CASE" = system-proxy ]; then
  unset http_proxy HTTP_PROXY https_proxy HTTPS_PROXY all_proxy ALL_PROXY no_proxy NO_PROXY
fi

mkdir -p "$STATE_ROOT/local-environment"
printf '%s\n' 'legacy-runtime-lock' > "$STATE_ROOT/local-environment/agent.lock"

SESSION_ARGS=(--no-devtools)
case "$FAKE_SESSION_CASE" in
  signing-unavailable)
    if [ "$(uname -s)" = Darwin ]; then
      if "$FAKE_SCRIPTS/dev_desktop.sh" "${SESSION_ARGS[@]}" > "$TEST_ROOT/preflight.log" 2>&1; then
        printf 'Unavailable signing identity unexpectedly permitted startup\n' >&2; exit 1
      fi
      rg -Fq 'No valid Apple Development or Developer ID Application' "$TEST_ROOT/preflight.log"
      [ ! -f "$FAKE_RUNTIME_STOPPED" ] && [ ! -f "$FAKE_GATEWAY_STOPPED" ]
      [ ! -f "$FAKE_ELECTRON_STARTED" ] && [ ! -f "$FAKE_BUILD_PID" ]
      [ ! -e "$STATE_ROOT/desktop/dev-runtime-bundle-v1" ]
    fi
    printf 'dev Desktop signing preflight test passed\n'
    exit 0
    ;;
  storage-*)
    printf '%s' 'retained opaque plugin state' > "$STATE_ROOT/local-environment/control.sqlite"
    mkdir -p "$STATE_ROOT/local-environment/runtime/managed/bin"
    cat > "$STATE_ROOT/local-environment/runtime/managed/bin/redeven" <<'SH'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$FAKE_RUNTIME_STOPPED"
SH
    chmod 700 "$STATE_ROOT/local-environment/runtime/managed/bin/redeven"
    if [ "$FAKE_SESSION_CASE" = storage-relocate ]; then
      SESSION_ARGS+=(--relocate-storage)
    else
      case "$FAKE_SESSION_CASE" in
        storage-blocked) expected='Plugin storage needs offline relocation' ;;
        storage-no-stop) SESSION_ARGS+=(--relocate-storage --no-stop); expected='cannot be combined with --no-stop' ;;
        storage-stop-only) SESSION_ARGS+=(--relocate-storage --stop-only); expected='cannot be combined with --stop-only' ;;
        storage-linked)
          SESSION_ARGS+=(--relocate-storage); expected='absolute author link'
          mkdir -p "$STATE_ROOT/local-environment/author-workspaces/source/node_modules/.bin"
          printf 'retained dependency' > "$STATE_ROOT/local-environment/author-workspaces/source/node_modules/tool.js"
          ln -s "$STATE_ROOT/local-environment/author-workspaces/source/node_modules/tool.js" "$STATE_ROOT/local-environment/author-workspaces/source/node_modules/.bin/tool"
          ;;
      esac
      if "$FAKE_SCRIPTS/dev_desktop.sh" "${SESSION_ARGS[@]}" > "$TEST_ROOT/preflight.log" 2>&1; then
        printf 'Invalid or unmigrated development startup unexpectedly succeeded\n' >&2
        exit 1
      fi
      rg -Fq -- "$expected" "$TEST_ROOT/preflight.log"
      [ "$(cat "$STATE_ROOT/local-environment/control.sqlite")" = 'retained opaque plugin state' ]
      [ ! -e "$STATE_ROOT/local-environment/storage-relocation.json" ]
      [ ! -f "$FAKE_RUNTIME_STOPPED" ]
      [ ! -f "$FAKE_ELECTRON_STARTED" ]
      [ ! -e "$STATE_ROOT/desktop/dev-runtime-bundle-v1" ]
      printf 'dev Desktop preflight test passed: %s\n' "$FAKE_SESSION_CASE"
      exit 0
    fi
    ;;
esac

SESSION_PID="$(node -e '
  const { spawn } = require("node:child_process");
  const fs = require("node:fs");
  const log = fs.openSync(process.argv[2], "w");
  const child = spawn(process.argv[1], process.argv.slice(3), {
    detached: true,
    stdio: ["ignore", log, log],
    env: process.env,
  });
  child.unref();
  process.stdout.write(String(child.pid));
' "$FAKE_SCRIPTS/dev_desktop.sh" "$TEST_ROOT/session.log" "${SESSION_ARGS[@]}")"
# Process startup can be delayed by concurrent builds on developer hosts.
# Wait for the actual milestone, bounded to 20s, and stop early on failure.
for _ in $(seq 1 400); do
  kill -0 "$SESSION_PID" 2>/dev/null || break
  if [ "$FAKE_SESSION_CASE" = build-interrupt ]; then
    [ -f "$FAKE_BUILD_PID" ] && break
  elif [ "$FAKE_SESSION_CASE" = gateway-interrupt ]; then
    [ -f "$FAKE_GATEWAY_PREPARING" ] && break
  else
    [ -f "$FAKE_ELECTRON_STARTED" ] && break
  fi
  sleep 0.05
done
if [ "$FAKE_SESSION_CASE" = build-interrupt ]; then
  [ -f "$FAKE_BUILD_PID" ] || { cat "$TEST_ROOT/session.log" >&2; exit 1; }
  build_pid=$(cat "$FAKE_BUILD_PID")
  kill -TERM "$SESSION_PID"
  for _ in $(seq 1 160); do
    if ! kill -0 "$build_pid" 2>/dev/null && ! kill -0 "$SESSION_PID" 2>/dev/null; then break; fi
    sleep 0.05
  done
  if kill -0 "$build_pid" 2>/dev/null || kill -0 "$SESSION_PID" 2>/dev/null || [ -f "$FAKE_ELECTRON_STARTED" ]; then
    cat "$TEST_ROOT/session.log" >&2
    printf 'Canceled parallel build retained a process or launched Desktop\n' >&2
    exit 1
  fi
  bundle_count=$(node -e 'process.stdout.write(String(require("node:fs").readdirSync(process.argv[1]).length))' "$STATE_ROOT/desktop/bundles")
  [ "$bundle_count" -eq 6 ] || { printf 'Canceled build left staging or published output\n' >&2; exit 1; }
  SESSION_PID=""
  printf 'dev Desktop cleanup test passed: %s\n' "$FAKE_SESSION_CASE"
  exit 0
fi
if [ "$FAKE_SESSION_CASE" = build-failure ]; then
  if ! rg -Fq 'unexpected or failed build' "$TEST_ROOT/session.log" || [ -f "$FAKE_ELECTRON_STARTED" ]; then
    cat "$TEST_ROOT/session.log" >&2
    exit 1
  fi
  printf 'dev Desktop cleanup test passed: %s\n' "$FAKE_SESSION_CASE"
  exit 0
fi
if [ "$FAKE_SESSION_CASE" = source-drift ]; then
  if ! rg -Fq 'Source changed during build' "$TEST_ROOT/session.log" \
    || [ -f "$FAKE_ELECTRON_STARTED" ] || [ -f "$FAKE_GATEWAY_STOPPED" ] || [ -f "$FAKE_RUNTIME_STOPPED" ]; then
    cat "$TEST_ROOT/session.log" >&2
    printf 'Source drift did not fail before starting development services\n' >&2
    exit 1
  fi
  bundle_count=$(node -e 'process.stdout.write(String(require("node:fs").readdirSync(process.argv[1]).length))' "$STATE_ROOT/desktop/bundles")
  if [ "$bundle_count" -ne 6 ]; then
    printf 'Rejected build published a bundle, pruned previous bundles, or left staging files\n' >&2
    exit 1
  fi
  printf 'dev Desktop cleanup test passed: %s\n' "$FAKE_SESSION_CASE"
  exit 0
fi
if [ "$FAKE_SESSION_CASE" = gateway-interrupt ] && [ ! -f "$FAKE_GATEWAY_PREPARING" ]; then
  cat "$TEST_ROOT/session.log" >&2
  printf 'dev Desktop did not reach Gateway preparation\n' >&2
  exit 1
fi
if [ "$FAKE_SESSION_CASE" != gateway-interrupt ] && [ ! -f "$FAKE_ELECTRON_STARTED" ]; then
  cat "$TEST_ROOT/session.log" >&2
  printf 'dev Desktop did not reach the Electron process\n' >&2
  exit 1
fi
if [ "$FAKE_SESSION_CASE" = electron-download ]; then
  rg -Fxq 'Downloading Electron binary...' "$TEST_ROOT/session.log"
  rg -Fxq 'Electron installer output' "$TEST_ROOT/session.log"
fi

bundle_count=$(node -e 'process.stdout.write(String(require("node:fs").readdirSync(process.argv[1]).filter(name => /^[a-f0-9]{64}$/.test(name)).length))' "$STATE_ROOT/desktop/bundles")
if [ "$bundle_count" -ne 3 ]; then
  cat "$TEST_ROOT/session.log" >&2
  printf 'expected launch to retain three development bundles, got %s\n' "$bundle_count" >&2
  exit 1
fi

case "$FAKE_SESSION_CASE" in
  interrupt) kill -INT "$SESSION_PID" ;;
  gateway-interrupt) kill -INT "$SESSION_PID" ;;
  terminate) kill -TERM "$SESSION_PID" ;;
esac
wait "$SESSION_PID" >/dev/null 2>&1 || true
SESSION_PID=""

for _ in $(seq 1 100); do
  [ -f "$FAKE_GATEWAY_STOPPED" ] && [ -f "$FAKE_RUNTIME_STOPPED" ] && break
  sleep 0.05
done
if { [ "$FAKE_SESSION_CASE" = interrupt ] || [ "$FAKE_SESSION_CASE" = terminate ]; } && [ ! -f "$FAKE_ELECTRON_STOPPED" ]; then
  cat "$TEST_ROOT/session.log" >&2
  printf 'Ctrl+C did not stop the Desktop process\n' >&2
  exit 1
fi
if [ ! -f "$FAKE_GATEWAY_STOPPED" ] || ! rg -Fq -- "service-stop --state-root $STATE_ROOT/gateways/fixture/state" "$FAKE_GATEWAY_STOPPED"; then
  cat "$TEST_ROOT/session.log" >&2
  printf 'Session exit did not stop the exact development Gateway\n' >&2
  exit 1
fi
if [ "$FAKE_SESSION_CASE" = gateway-interrupt ] && [ -f "$FAKE_ELECTRON_STARTED" ]; then
  printf 'Desktop started despite cancellation during Gateway preparation\n' >&2
  exit 1
fi
if [ "$FAKE_SESSION_CASE" = gateway-failure ] && ! rg -Fq 'Development Gateway unavailable (fixture): Gateway startup failed' "$TEST_ROOT/session.log"; then
  printf 'Desktop launch lost the Gateway failure diagnostic\n' >&2
  exit 1
fi
if [ "$FAKE_SESSION_CASE" = normal ]; then
  rm "$FAKE_RUNTIME_STOPPED" "$FAKE_GATEWAY_STOPPED"
  "$FAKE_SCRIPTS/dev_desktop.sh" --stop-only > "$TEST_ROOT/stop-only.log" 2>&1
  if [ ! -f "$FAKE_RUNTIME_STOPPED" ] || [ ! -f "$FAKE_GATEWAY_STOPPED" ]; then
    cat "$TEST_ROOT/stop-only.log" >&2
    printf 'Stop-only did not use the saved bundle and Gateway connection\n' >&2
    exit 1
  fi
fi
if [ ! -f "$FAKE_RUNTIME_STOPPED" ]; then
  cat "$TEST_ROOT/session.log" >&2
  printf 'Development session exit did not stop the current local Runtime\n' >&2
  exit 1
fi
if ! rg -Fq -- "--runtime-root $STATE_ROOT/local-environment" "$FAKE_RUNTIME_STOPPED" \
  || ! rg -Fq -- "--state-root $STATE_ROOT" "$FAKE_RUNTIME_STOPPED" \
  || rg -Fq -- "--state-root $STATE_ROOT/local-environment" "$FAKE_RUNTIME_STOPPED"; then
  cat "$FAKE_RUNTIME_STOPPED" >&2
  printf 'Ctrl+C did not use the Local Runtime root with the outer Desktop state root\n' >&2
  exit 1
fi

printf 'dev Desktop cleanup test passed: %s\n' "$FAKE_SESSION_CASE"
