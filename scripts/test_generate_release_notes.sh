#!/usr/bin/env bash
set -euo pipefail

repo_root="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
script_path="${repo_root}/scripts/generate_release_notes.sh"
tmpdir="$(mktemp -d "${TMPDIR:-/tmp}/redeven-release-notes.XXXXXX")"

cleanup() {
  rm -rf "${tmpdir}"
}

trap cleanup EXIT

assert_contains() {
  local path="$1"
  local needle="$2"

  if ! grep -Fq -- "$needle" "$path"; then
    echo "expected to find in ${path}: ${needle}" >&2
    echo "--- file contents ---" >&2
    cat "$path" >&2
    exit 1
  fi
}

commit_with_message() {
  local repo_dir="$1"
  local message="$2"
  local file_path="${repo_dir}/history.txt"

  printf '%s\n' "$message" >> "$file_path"
  git -C "$repo_dir" add history.txt
  git -C "$repo_dir" commit -qm "$message"
}

git init -q "$tmpdir"
git -C "$tmpdir" config user.name "Release Notes Test"
git -C "$tmpdir" config user.email "release-notes-test@example.com"

commit_with_message "$tmpdir" "chore: bootstrap release flow"
git -C "$tmpdir" tag v0.1.0

commit_with_message "$tmpdir" "feat(envapp): render user turns from structured inputs"
commit_with_message "$tmpdir" "fix(git-browser): lazy-load diff content"
commit_with_message "$tmpdir" "feat(envapp): add debug console mode"
commit_with_message "$tmpdir" "chore(deps): bump floeterm to v0.4.9"
git -C "$tmpdir" tag v0.1.1

release_notes_path="${tmpdir}/release-notes-v0.1.1.md"
(
  cd "$tmpdir"
  GITHUB_REPOSITORY="test/redeven" sh "$script_path" v0.1.1 "$release_notes_path"
)

assert_contains "$release_notes_path" "## Release Highlights"
assert_contains "$release_notes_path" "- Workspace UI: add debug console mode; render user turns from structured inputs."
assert_contains "$release_notes_path" "- Git tools: lazy-load diff content."
assert_contains "$release_notes_path" "- Maintenance: bump floeterm to v0.4.9."
assert_contains "$release_notes_path" "- Full commit diff: [v0.1.0...v0.1.1](https://github.com/test/redeven/compare/v0.1.0...v0.1.1)"

commit_with_message "$tmpdir" "chore(deps-dev): bump brace-expansion"
git -C "$tmpdir" tag v0.1.2

maintenance_notes_path="${tmpdir}/release-notes-v0.1.2.md"
(
  cd "$tmpdir"
  GITHUB_REPOSITORY="test/redeven" sh "$script_path" v0.1.2 "$maintenance_notes_path"
)

assert_contains "$maintenance_notes_path" "## Release Highlights"
assert_contains "$maintenance_notes_path" "- Maintenance: bump brace-expansion."

(
  cd "$tmpdir"
  mkdir -p scripts internal/runtimeservice
  contract=internal/runtimeservice/compatibility_contract.json
  printf '%s\n' '{"release_review":{"release_version":"v0.1.3"}}' > "$contract"
  git add "$contract"
  git commit -qm 'chore: record compatibility review'
  history=$(git rev-parse HEAD)
  tree=$(git rev-parse 'HEAD^{tree}')
  published=$(git commit-tree "$tree" -m 'published release')
  printf '{"v0.1.3":{"published_commit":"%s","tree":"%s","history_commit":"%s"}}\n' "$published" "$tree" "$history" > scripts/release_baselines.json
  git add scripts/release_baselines.json
  git commit -qm 'fix(release): preserve the reviewed release range'
  resolver="$repo_root/scripts/release_baseline.cjs"
  for published_ref in absent present; do
    if [[ $published_ref == present ]]; then git tag -a v0.1.3 "$published" -m 'released'; fi
    [[ $(node "$resolver" v0.1.4) == "v0.1.3 $history" ]]
    GITHUB_REPOSITORY=test/redeven sh "$script_path" v0.1.4 notes.md
    assert_contains notes.md "compare/$history...v0.1.4"
    assert_contains notes.md 'preserve the reviewed release range'
    if grep -q 'record compatibility review' notes.md; then exit 1; fi
  done
  reject() {
    if node "$resolver" "$1" > result.log 2>&1; then echo "accepted invalid baseline: $2" >&2; exit 1; fi
    assert_contains result.log "$2"
  }
  git tag -f v0.1.3 HEAD
  reject v0.1.4 'published tag identity changed'
  git tag -d v0.1.3
  sed "s/$tree/$history/" < scripts/release_baselines.json > changed.json
  mv changed.json scripts/release_baselines.json
  reject v0.1.4 'history tree differs'
  git restore scripts/release_baselines.json
  sed "s/$history/$published/" < scripts/release_baselines.json > changed.json
  mv changed.json scripts/release_baselines.json
  reject v0.1.4 'merge-base --is-ancestor'
  git restore scripts/release_baselines.json
  sed 's/v0.1.3/v0.1.4/' < scripts/release_baselines.json > changed.json
  mv changed.json scripts/release_baselines.json
  reject v0.1.5 'history contract does not identify v0.1.4'
  git restore scripts/release_baselines.json
  git tag v0.1.4-rc.2 HEAD
  git tag v0.1.4-rc.10 HEAD
  [[ $(node "$resolver" v0.1.4) == 'v0.1.4-rc.10 v0.1.4-rc.10' ]]
  git tag v0.1.4 HEAD
  [[ $(node "$resolver" v0.1.5) == 'v0.1.4 v0.1.4' ]]
  node -e 'const fs = require("node:fs"); const file = "scripts/release_baselines.json"; const records = JSON.parse(fs.readFileSync(file)); records["v0.1.4"] = {failed_run:"42", tagged_commit:process.argv[1]}; fs.writeFileSync(file,JSON.stringify(records));' "$(git rev-parse HEAD)"
  [[ $(node "$resolver" v0.1.5) == 'v0.1.4-rc.10 v0.1.4-rc.10' ]]
  reject v0.1.4 'cannot reuse failed release tag'
  git tag -f v0.1.4 "$history"
  reject v0.1.5 'failed tag identity changed'
  git restore scripts/release_baselines.json
  git tag v9.0.0 HEAD
  reject v0.1.5 'a newer release already exists'
  git clone -q --depth=1 "file://$tmpdir" shallow
  cd shallow
  reject v9.0.1 'requires full history'
)

invalid_output="${tmpdir}/invalid.out"
invalid_error="${tmpdir}/invalid.err"

if (
  cd "$tmpdir"
  GITHUB_REPOSITORY="test/redeven" sh "$script_path" bad-tag "${tmpdir}/invalid.md" >"$invalid_output" 2>"$invalid_error"
); then
  echo "expected invalid tag invocation to fail" >&2
  exit 1
fi

assert_contains "$invalid_error" "invalid release tag: bad-tag"

echo "release notes generator checks passed"
