#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${FLOEGENCE_TEST_RUN_DIR:?use floegence-test}" "${FLOEGENCE_TEST_REPORTS:?}" "${TMPDIR:?}"
module=github.com/floegence/floret/v7
reports="$FLOEGENCE_TEST_REPORTS/prefix"
scratch=$(mktemp -d "$TMPDIR/flower-prefix.XXXXXXXX")
mkdir -p "$reports"
mode=${1:-matrix}
cleanup() {
  local result=$?
  if rm -rf -- "$scratch" && [[ ! -e "$scratch" ]]; then echo scratch_released > "$reports/cleanup.txt"; else echo scratch_retained > "$reports/cleanup.txt"; result=1; fi
  printf 'mode=%s\nexit=%s\n' "$mode" "$result" > "$reports/result.txt"
  exit "$result"
}
trap cleanup EXIT
export GOWORK=off REDEVEN_FLOWER_PREFIX_LIVE=1
: "${REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT:?set the read-only local Environment source directory}"
GIT_INDEX_FILE="$scratch/index" git read-tree HEAD
GIT_INDEX_FILE="$scratch/index" git add -A -- .
tree=$(GIT_INDEX_FILE="$scratch/index" git write-tree)
printf 'redeven=%s\nredeven_tree=%s\n' "$(git rev-parse HEAD)" "$tree" > "$reports/build.txt"
go version >> "$reports/build.txt"
modfile="$scratch/baseline.mod"
source_root="$scratch/source"; mkdir "$source_root"
git archive "$tree" | tar -x -C "$source_root"
cd "$source_root"
release=$(go list -mod=readonly -m -f '{{if not .Replace}}{{.Version}}{{end}}' "$module")
[[ $release =~ ^v7\.[0-9]+\.[0-9]+$ ]] || { echo 'production must pin a formal Floret release' >&2; exit 2; }
baseline=v7.159.2-0.20261211075438-3319a81f3358
cp go.mod "$modfile"; cp go.sum "$scratch/baseline.sum"
go mod edit -modfile="$modfile" -require="$module@$baseline"
go mod download -modfile="$modfile" "$module@$baseline"
status=0
[[ $# == 0 || ( $# == 1 && ( $1 == --probe || $1 == --boundaries || $1 == --shared || $1 == --over-200k ) ) ]] || exit 2
if [[ $mode == matrix || $mode == --probe ]]; then
  export REDEVEN_PREFIX_UI_ROOT="$source_root"
  (
    cd "$REDEVEN_PREFIX_UI_ROOT/internal/envapp/ui_src"
    [[ $(node -p 'process.versions.node') == "$(cat "$REDEVEN_PREFIX_UI_ROOT/.node-version")" ]]
    npm ci --no-audit --no-fund
    browser=chromium; [[ $(uname -s) != Darwin ]] || browser=webkit
    node_modules/.bin/playwright install "$browser"
    printf 'browser=%s\n' "$browser" >> "$reports/build.txt"
  ) > "$reports/browser-dependencies.log" 2>&1
fi
for construction in release baseline; do
  if [[ $# != 0 && $construction == baseline ]]; then break; fi
  args=(-mod=readonly); version=$release
  sum=$(awk -v mod="$module" -v ver="$release" '$1 == mod && $2 == ver {print $3}' go.sum)
  if [[ $construction == baseline ]]; then
    args+=(-modfile="$modfile"); version=$baseline; sum='h1:KQM1mrHJHxmkjAZXBy7XHRg0+HsW8fzKyzEisvr8Bx4='
  fi
  [[ $sum == h1:* && $(go list "${args[@]}" -m -f '{{if not .Replace}}{{.Version}} {{.Sum}}{{end}}' "$module") == "$version $sum" ]]
  go test "${args[@]}" -c -o "$scratch/$construction.test" ./internal/ai
  go version -m "$scratch/$construction.test" | awk -v mod="$module" -v ver="$version" -v sum="$sum" -v build="$construction" '
    $1 == "dep" && $2 == mod && $3 == ver && $4 == sum { print build, $0; found++ }
    $1 == "=>" { replaced=1 } END { exit (found != 1 || replaced) }' >> "$reports/build.txt"
  pids=()
  for route in DeepSeek magpie; do
    mkdir -p "$reports/$construction/$route"
    (
      export REDEVEN_FLOWER_PREFIX_CONSTRUCTION=$construction REDEVEN_FLOWER_COMPACTION_REPORT_DIR="$reports/$construction"
      scenarios=(manual_1 manual_2 manual_3); [[ $construction != release ]] || scenarios+=(small_history manual_configured_surface automatic_configured_window automatic_explicit_output summary_faults multibatch_media lineage_boundaries long_native_summary automatic_shared_generations)
      if [[ ${1:-} == --probe ]]; then scenarios=(manual_1); fi
      if [[ ${1:-} == --boundaries ]]; then scenarios=(lineage_boundaries); fi
      if [[ $mode == --shared ]]; then scenarios=(automatic_shared_generations); fi
      if [[ $mode == --over-200k ]]; then scenarios=(long_native_summary automatic_shared_generations); fi
      tests=$(IFS='|'; echo "${scenarios[*]}")
      cd internal/ai
      "$scratch/$construction.test" -test.v -test.run "^TestFlowerPrefixLive$/^$route$/^($tests)\$" -test.timeout 150m > "$reports/$construction/$route/test.log" 2>&1
      for scenario in "${scenarios[@]}"; do jq -e '.passed == true and (.requests|length)>0' "$reports/$construction/$route/$scenario/report.json" >/dev/null; done
      if [[ $construction == release && ( $mode == matrix || $mode == --probe ) ]]; then jq -e '.browser_reload_recall and .restart_generation_two and .retry_after_injected_failure' "$reports/$construction/$route/manual_1/report.json" >/dev/null; fi
    ) & pids+=("$!")
  done
  for pid in "${pids[@]}"; do wait "$pid" || status=1; done
done
if [[ $# == 0 ]]; then python3 scripts/report_flower_prefix.py "$reports" > "$reports/paired-samples.json" || status=1; fi
exit "$status"
