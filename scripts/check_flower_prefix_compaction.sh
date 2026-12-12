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
export REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT=${REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT:-$HOME/.redeven-dev/redeven-1854757905/local-environment}
GIT_INDEX_FILE="$scratch/index" git read-tree HEAD
GIT_INDEX_FILE="$scratch/index" git add -A -- .
tree=$(GIT_INDEX_FILE="$scratch/index" git write-tree)
printf 'redeven=%s\nredeven_tree=%s\n' "$(git rev-parse HEAD)" "$tree" > "$reports/build.txt"
go version >> "$reports/build.txt"
modfile="$scratch/candidate.mod"
source_root="$scratch/source"; mkdir "$source_root"
git archive "$tree" | tar -x -C "$source_root"
cd "$source_root"
cp go.mod "$modfile"; cp go.sum "$scratch/candidate.sum"
: "${FLORET_CANDIDATE_ARTIFACT:?supply the standalone floret-candidate artifact from the local adoption gate}"
  version=$(cat "$FLORET_CANDIDATE_ARTIFACT/list")
  [[ $version =~ ^v7\.[0-9]+\.[0-9]+-candidate\.[0-9a-f]+$ ]] || exit 2
  dest="$scratch/proxy/$module/@v"; mkdir -p "$dest"
  cp "$FLORET_CANDIDATE_ARTIFACT/$version".{mod,info,zip} "$FLORET_CANDIDATE_ARTIFACT/"{list,source.txt,SHA256SUMS} "$dest/"
  (cd "$dest" && shasum -a 256 -c SHA256SUMS) >> "$reports/build.txt"
  cat "$dest/source.txt" >> "$reports/build.txt"
  export GOPROXY="file://$scratch/proxy,$(go env GOPROXY)" GONOSUMDB="$module"
  go mod edit -modfile="$modfile" -require="$module@$version"
  go mod download -modfile="$modfile" -json "$module@$version" | jq '{Path,Version,Sum,GoModSum}' >> "$reports/build.txt"
  [[ $(go list -modfile="$modfile" -m -f '{{if not .Replace}}{{.Version}}{{end}}' "$module") == "$version" ]]
status=0
[[ $# == 0 || ( $# == 1 && ( $1 == --probe || $1 == --boundaries ) ) ]] || exit 2
if [[ ${1:-} != --boundaries ]]; then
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
for construction in candidate baseline; do
  if [[ $# != 0 && $construction == baseline ]]; then break; fi
  args=(-mod=readonly); [[ $construction != candidate ]] || args+=(-modfile="$modfile")
  go test "${args[@]}" -c -o "$scratch/$construction.test" ./internal/ai
  go version -m "$scratch/$construction.test" | awk '/github.com\/floegence\/floret\/v7/{print}' >> "$reports/build.txt"
  pids=()
  for route in DeepSeek magpie; do
    mkdir -p "$reports/$construction/$route"
    (
      export REDEVEN_FLOWER_PREFIX_CONSTRUCTION=$construction REDEVEN_FLOWER_COMPACTION_REPORT_DIR="$reports/$construction"
      scenarios=(manual_1 manual_2 manual_3); [[ $construction != candidate ]] || scenarios+=(small_history manual_configured_surface automatic_configured_window automatic_explicit_output summary_faults multibatch_media lineage_boundaries)
      if [[ ${1:-} == --probe ]]; then scenarios=(manual_1); fi
      if [[ ${1:-} == --boundaries ]]; then scenarios=(lineage_boundaries); fi
      tests=$(IFS='|'; echo "${scenarios[*]}")
      cd internal/ai
      "$scratch/$construction.test" -test.v -test.run "^TestFlowerPrefixLive$/^$route$/^($tests)\$" -test.timeout 150m > "$reports/$construction/$route/test.log" 2>&1
      for scenario in "${scenarios[@]}"; do jq -e '.passed == true and (.requests|length)>0' "$reports/$construction/$route/$scenario/report.json" >/dev/null; done
      if [[ $construction == candidate && ${1:-} != --boundaries ]]; then jq -e '.browser_reload_recall and .restart_generation_two and .retry_after_injected_failure' "$reports/$construction/$route/manual_1/report.json" >/dev/null; fi
    ) & pids+=("$!")
  done
  for pid in "${pids[@]}"; do wait "$pid" || status=1; done
done
if [[ $# == 0 ]]; then python3 scripts/report_flower_prefix.py "$reports" > "$reports/paired-samples.json" || status=1; fi
exit "$status"
