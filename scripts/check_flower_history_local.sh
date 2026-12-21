#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT_DIR"
export GOWORK=off
python3 scripts/check_flower_storage_compatibility.py
go test -tags flower_history_qualification ./internal/ai -count=1 -timeout=10m -run '^(TestFlowerEveryHistoricalWriterUpgradesAndContinues|TestFlowerReleasedCompactionWritersUpgradeAndContinue|TestFlowerDeferredLifecycleReadPreservesWaitingWork|TestFlowerReleasedCorrectionFailuresUpgradeAndRecover|TestFlowerFailedContinuationIsThreadLocal|TestOrdinarySendReachesProviderAfterRestart)$'
source scripts/ui_package_common.sh
cd internal/envapp/ui_src
ui_pkg_ensure_dependencies "$PWD"
ui_pkg_run_pnpm exec vitest run --config vitest.flower-isolation.config.ts
ui_pkg_run_pnpm exec playwright install chromium
browser_tests=(
  src/ui/FlowerSurface.liveProcessSpacing.browser.test.tsx
  src/ui/FlowerSurface.assistantPublication.browser.test.tsx
  src/ui/FlowerSurface.replyContinuity.browser.test.tsx
  src/ui/FlowerSurface.streamingStability.browser.test.tsx
  src/ui/FlowerSurface.streamingLinkScroll.browser.test.tsx
  src/ui/FlowerSurface.readingSequence.browser.test.tsx
  src/ui/FlowerSurface.pagedSend.browser.test.tsx
  src/ui/FlowerSurface.pagedRetry.browser.test.tsx
  src/ui/FlowerSurface.pagedInputResponse.browser.test.tsx
)
# Vitest can silently ignore a missing filter when other suites still match.
for suite in "${browser_tests[@]}"; do
  [[ -s "$suite" ]] || ui_pkg_die "Missing required Redi browser suite: $suite"
done
ui_pkg_run_pnpm run test:browser -- "${browser_tests[@]}"
