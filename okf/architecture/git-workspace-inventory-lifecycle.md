---
type: Runtime Contract
title: Git workspace inventory lifecycle
tags: [architecture, git, runtime, filesystem, transport]
lifecycle: contract
reviewed_at: "2026-11-09"
---
# Summary

Page immutable Git snapshots by revision. Git/Files mutations coordinate topology and invalidate snapshots around effects. Oversized, stale, malformed or exhausted reads return bounded typed errors while keeping Flowersec connected. Display grants no authority.

# Contract

- Stream NUL-delimited porcelain v2. Reserve token, record, path, heap, process, capture and cache budgets upfront. Key coordination/revisions by filesystem identity.
- `git.getCapabilities` advertises versioned pages, path/directory status and stash-section diff. `git.listWorkspacePathStatuses` returns rows or counts for bounded known paths without descendants.
- One Agent coordinates cancellable topology, active worktrees, ordered locks, fair per-repo reads/writes, epochs, processes and snapshots. Bound handlers/pipes despite escaped descendants.
- Before deletion recheck reviewed fingerprint covering branch/base commits, merge eligibility, repo/worktree identity, dirty paths/status, ignored summaries, blockers and consent.
- Bound status and `ls-files --others --ignored --exclude-standard --directory --no-empty-directory -z`. Collapse ignored directories without recursion, metadata or checksums. Content-only changes there or in dirty files preserve consent if paths, status and identity hold.

Budget cancellable shortstat across full index for staged additions/deletions. Omit on failure. Binary changes and pure renames add zero lines.

## Mutation scope and branch removal

- Resolve stage/unstage sections, directories and literal paths via private NUL-delimited pathspec file. Changes cannot stage conflicts. Preserve unselected stages.
- Review all linked worktrees. Switch primary off target branch before deletion.
- Block either mode with localized `blocking_code` for inaccessible/replaced identity, primary, lock or nested registered worktree (even detached). Lock/topology changes void review.
- Require separate discard consent for tracked/untracked/ignored content. Force relaxes merge checks only. Never auto-unlock.

# Boundaries

Git remains authoritative. External writers lack transactions. Flowersec owns transport. Exclude non-Git RPCs and escaped processes.

# Evidence

- `redeven:internal/gitrepo/workspace.go`, `mutations.go`, `delete_branch_review.go`
- `redeven:internal/gitrepo/workspace_mutation_scope_test.go`, `delete_branch_topology_test.go` check topology and consent.
- `redeven:internal/gitrepo/service_e2e_test.go` - RPC deletion and primary protection.
- `redeven:internal/gitrepo/delete_branch_large_worktree_test.go` - Ignored files, consent, identity.
