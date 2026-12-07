#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)
ROOT_DIR=$(cd -- "$SCRIPT_DIR/.." &> /dev/null && pwd)
cd "$ROOT_DIR"

if [ "${1:-}" != "" ] && [ "${1:-}" != "--ci" ]; then
  echo "usage: ./scripts/check_floret_dependency_boundary.sh [--ci]" >&2
  exit 2
fi

fail() {
  echo "[ERROR] $*" >&2
  exit 1
}

require_source() {
  local file=$1
  local marker=$2
  rg -Fq "$marker" "$file" || fail "$file is missing required Floret v7 boundary: $marker"
}

echo "[INFO] checking published Floret v7 dependency"
# The published-release contract owns the pin, checksums and license notice.
# Do not maintain a second version literal that can drift during adoption.
GOWORK=off go test -count=1 ./internal/session -run '^TestFloretDependencyUsesPublishedRelease$'
redeven_go_version=$(GOWORK=off go list -m -f '{{.GoVersion}}')
floret_go_version=$(GOWORK=off go list -m -f '{{.GoVersion}}' github.com/floegence/floret/v7)
[[ "$redeven_go_version" == "$floret_go_version" ]] \
  || fail "Redeven Go $redeven_go_version must match published Floret Go $floret_go_version"
[[ "$(GOWORK=off go env GOVERSION)" == "go$redeven_go_version" ]] \
  || fail "local checks must use the module Go $redeven_go_version toolchain"
if rg -n '^replace .*floegence/floret|github\.com/floegence/floret/v7\s*=>' go.mod; then
  fail "Floret must not use a Go module replacement"
fi
for workspace in go.work go.work.sum; do
  [ ! -e "$workspace" ] || fail "$workspace is temporary local wiring and must be removed"
done
if rg -n --glob 'go.mod' --glob 'package.json' --glob '*lock*' \
  '(file:(/|\.)|link:(/|\.)|workspace:|portal:|\.\./floret|/floret-flower-simplification)' .; then
  fail "published dependency manifests must not contain sibling wiring"
fi

echo "[INFO] checking consumer turn kinds against the published Floret API"
GOWORK=off go run ./internal/cmd/flower-turn-contract --check

echo "[INFO] checking public imports and storage ownership"
if rg -n --glob '*.go' --glob '!**/*_test.go' \
  'github\.com/floegence/floret(?:"$|/v[0-6](?:/|"$))' internal cmd; then
  fail "production must import only the Floret v7 module"
fi
if rg -n --glob '*.go' --glob '!**/*_test.go' \
  'github\.com/floegence/floret/v7/internal/' internal cmd; then
  fail "Redeven must not import Floret internals"
fi
if rg -n --glob '*.go' --glob '!**/*_test.go' \
  'dynamicToolSurfaceProvider|buildDynamicToolSurfaceConfig|floretHostedPreparation' internal/ai; then
  fail "Flower production must use the published dynamic tool surface boundary"
fi
require_source internal/ai/floret_runtime.go 'flruntime.WithAgentDynamicToolSurface(r.liveFloretToolSurface(surfaceConfig))'
require_source internal/ai/run_tool_surface.go 'current.InitialProviderSurface = request.InitialProviderSurface'
require_source internal/ai/run_tool_surface.go 'RefreshProviderSurface: true'
if rg -n --glob '*.go' --glob '!**/*_test.go' \
  'CREATE TABLE floret_|INSERT INTO floret_|UPDATE floret_|DELETE FROM floret_' internal cmd; then
  fail "Redeven must not access Floret-owned schema"
fi

require_source internal/ai/model_gateway_chatgpt.go 'history.CommitAssistant(completed.ID, result.Text, callItems, output)'
if rg -n 'assistantFragments|fragmentStart' internal/ai/model_gateway.go; then
  fail "Responses native history must not follow presentation fragment boundaries"
fi

echo "[INFO] checking typed ThreadService production path"
require_source internal/ai/floret_bootstrap.go 'host.ThreadService(effects)'
rg -q 'threadRuntime[[:space:]]+flruntime[.]ThreadService' internal/ai/floret_bootstrap.go \
  || fail "Floret bootstrap must retain the typed ThreadService boundary"
require_source internal/ai/send_user_turn.go 'flruntime.ThreadCommandService'
require_source internal/ai/send_user_turn.go 'commands.SendAck'
require_source internal/ai/compact_thread_context.go 'flruntime.ThreadContextCompactor'
require_source internal/ai/compact_thread_context.go 'compactor.CompactContext'
require_source internal/ai/thread_goal.go 'flruntime.ThreadGoalController'
require_source internal/ai/thread_goal.go 'flruntime.ThreadGoalSubmitter'
require_source internal/ai/floret_runtime.go 'flruntime.WithAgentGoals()'
if rg -n --glob '*.go' --glob '!**/*_test.go' 'WithAgentManualCompactions|ManualCompactionSource|flowerManualCompactionSource' internal/ai; then
  fail "Redeven must use independent compaction instead of ordinary-turn manual sources"
fi
require_source internal/ai/stop_thread.go 'flruntime.ThreadCommandService'
require_source internal/ai/stop_thread.go 'commands.CancelAck(ctx, flruntime.CancelInput{'
require_source internal/ai/queue.go 'flruntime.ThreadQueueController'
require_source internal/ai/queue.go 'flruntime.ThreadSteeringController'
require_source internal/ai/queue.go 'controller.SteerQueued'
require_source internal/ai/queue.go 'editor.EditQueued'
require_source internal/ai/approval_command.go '.Respond('
require_source internal/ai/retry_thread_continuation.go 'commands.RetryAck('
require_source internal/ai/flower_runtime_update.go 'flruntime.ThreadFactsSource'
require_source internal/ai/flower_runtime_update.go 'source.SubscribeFacts'
require_source internal/ai/floret_runtime.go 'floretEffectAuthorizationGateForRun'
require_source internal/ai/floret_runtime.go 'flruntime.WithAgentRunLabels(labels)'
require_source internal/ai/subagents_floret.go 'ThreadScope{ParentID:'
require_source internal/ai/subagents_floret.go 'controller.Steer('
require_source internal/ai/subagent_input_operations.go 'controller.SteerQueued('
if rg -n 'args\["interrupt"\]|"interrupt":' internal/ai/subagents_floret.go internal/ai/builtin_tool_handlers.go; then
  fail "SubAgent input must use the single canonical steering path"
fi

legacy_pattern='TurnAdmissionReceipt|ExecuteAdmission|AdmitTurn|authority.?barrier|RecoveryHandle|ProjectionDelta|PendingToolRecovery|approval.?generation|admission.?handoff|receipt.?observation|ensureCanonicalPermissionSnapshotPersisted|pendingCommandID'
if rg -n -i --pcre2 --glob '*.go' --glob '!**/*_test.go' "$legacy_pattern" internal/ai; then
  fail "Redeven production retains a removed Floret lifecycle path"
fi

require_source internal/ai/floret_thread_context.go 'flowerCurrentContextProjection'
require_source internal/ai/floret_thread_context.go 'current.Context'
if rg -n --glob '*.go' --glob '!**/*_test.go' 'publishFlowerRuntimeContextUsage|readCanonicalThreadContextProjection|lastVisibleTimelineAnchor|streamEventContextUsage|streamEventContextCompaction' internal/ai; then
  fail "Flower must use one versioned current context path"
fi

echo "[INFO] checking one workspace live transport and bounded UI state"
require_source internal/ai/flower_live_stream.go 'FlowerLiveStreamReady'
require_source desktop/src/main/runtimeFlowerRoutes.ts "{ path: '/_redeven_proxy/api/ai/flower/stream', methods: ['GET'] }"
require_source internal/flower_ui/src/threadCache.ts 'createThreadCache'
require_source internal/flower_ui/src/liveTransport.ts 'connectionEpoch'
require_source internal/flower_ui/src/transportOutbox.ts 'createTransportOutbox'
ui_legacy_pattern='approvalDecisionHandoff|consumedInputAdmissions|selectedThreadDetailID|sidebarActiveThreadID|loadingThreadID|pendingSubmission|threadStopping|continuationRetryingThreadID|thread_generation|summary_generation|retention_gap|replay_cursor|event_cursor'
if rg -n --pcre2 --glob '*.{ts,tsx}' --glob '!**/*test*' "$ui_legacy_pattern" \
  internal/flower_ui/src desktop/src/welcome/flower internal/envapp/ui_src/src/ui/flower; then
  fail "Flower production retains a removed local lifecycle or replay state"
fi

echo "[INFO] checking product schema boundary"
GOWORK=off go run ./internal/cmd/threadstore-boundary-contract --check --root .
GOWORK=off go test ./internal/ai/threadstore ./internal/boundarycontract -count=1

require_source internal/ai/floret_tools.go "EffectOutcomeUncertain"

echo "[INFO] Floret v7 dependency boundary passed"
