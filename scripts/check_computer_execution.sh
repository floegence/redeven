#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
temporary="$(mktemp -d "${TMPDIR:-/tmp}/redeven-computer-check.XXXXXX")"
trap 'rm -rf -- "$temporary"' EXIT

# These fixtures use disposable browser profiles and private input channels.
# They never attach to a daily browser or inject input into the host desktop.
GOWORK=off go build -o "$temporary/redeven" ./cmd/redeven
REDEVEN_BROWSER_BRIDGE_BINARY="$temporary/redeven" node --test --test-concurrency=1 \
  internal/envapp/ui_src/scripts/computerCompleteInteraction.node-test.mjs \
  internal/envapp/ui_src/scripts/computerActionReceipt.node-test.mjs \
  internal/envapp/ui_src/scripts/computerOperationScope.node-test.mjs \
  internal/envapp/ui_src/scripts/computerNavigationOptions.node-test.mjs \
  internal/envapp/ui_src/scripts/computerContracts.node-test.mjs \
  internal/envapp/ui_src/scripts/computerFactualResults.node-test.mjs \
  internal/envapp/ui_src/scripts/computerGeometry.node-test.mjs \
  internal/envapp/ui_src/scripts/computerModelImage.node-test.mjs \
  internal/envapp/ui_src/scripts/computerDrag.node-test.mjs \
  internal/envapp/ui_src/scripts/computerReliability.node-test.mjs \
  internal/envapp/ui_src/scripts/computerObservation.node-test.mjs \
  internal/envapp/ui_src/scripts/computerScript.node-test.mjs \
  internal/envapp/ui_src/scripts/computerEvaluation.node-test.mjs \
  internal/envapp/ui_src/scripts/computerReadContract.node-test.mjs \
  internal/envapp/ui_src/scripts/computerObservationLifetime.node-test.mjs \
  internal/envapp/ui_src/scripts/computerSemanticSampling.node-test.mjs \
  internal/envapp/ui_src/scripts/computerConsistency.node-test.mjs \
  internal/envapp/ui_src/scripts/computerTaskQualification.node-test.mjs \
  internal/envapp/ui_src/scripts/computerFieldIntegrity.node-test.mjs \
  internal/envapp/ui_src/scripts/computerSourceFidelity.node-test.mjs \
  internal/envapp/ui_src/scripts/computerSourceOrder.node-test.mjs \
  internal/envapp/ui_src/scripts/computerBrowser.node-test.mjs \
  internal/envapp/ui_src/scripts/computerNavigation.node-test.mjs \
  internal/envapp/ui_src/scripts/computerBrowserHost.node-test.mjs \
  internal/envapp/ui_src/scripts/redevenBrowserHost.node-test.mjs \
  internal/envapp/ui_src/scripts/computerKeyOutcome.node-test.mjs \
  internal/envapp/ui_src/scripts/computerNativeURL.node-test.mjs \
  internal/envapp/ui_src/scripts/computerFileAcceptance.node-test.mjs \
  internal/envapp/ui_src/scripts/computerExtensionDirectory.node-test.mjs \
  internal/envapp/ui_src/scripts/computerPopup.node-test.mjs \
  internal/envapp/ui_src/scripts/computerExtensionLifecycle.node-test.mjs \
  internal/envapp/ui_src/scripts/computerExtensionInstall.node-test.mjs \
  internal/envapp/ui_src/scripts/computerExtension.node-test.mjs \
  internal/envapp/ui_src/scripts/computerNativeMessaging.node-test.mjs
# The managed sandbox fixture requires the Runtime-owned endpoint supplied by
# TestManagedBrowserSandboxIntegration inside this qualification.
node scripts/check_browser_qualification.mjs
GOWORK=off go test ./internal/ai \
  -run '^TestComputerPartialErrorAndUnknownOutcome' -count=1
node scripts/check_computer_host_safety.mjs
node --test scripts/computer_benchmark_report.test.mjs
REDEVEN_COMPUTER_BUNDLE_QUALIFICATION=1 node --test scripts/stage_computer_resources.test.mjs
if [[ "$(uname -s)" == Darwin ]]; then
  swift test --package-path desktop/native/computer-host
  swift build -c release --package-path desktop/native/computer-host
  cp desktop/native/computer-host/.build/release/redeven-computer-host "$temporary/redeven-computer-host"
  node scripts/stage_desktop_access.mjs "$temporary/redeven-computer-host" "$temporary/Redeven Desktop Access Dev.app"
  node scripts/check_macos_computer_protocol.mjs "$temporary/redeven-computer-host"
fi

# The foreground macOS fixture and paired online benchmark remain explicit
# qualification runs; they require an unlocked desktop and model credentials.
