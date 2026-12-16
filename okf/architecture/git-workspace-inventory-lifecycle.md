---
type: Runtime Contract
title: Git workspace inventory lifecycle
tags: [architecture, git, runtime, filesystem, transport]
lifecycle: contract
reviewed_at: "2026-11-09"
---
# Summary

Git queries expose bounded immutable snapshots with revision-bound paging. Git/Files mutations coordinate topology and invalidate snapshots around effects; display grants no authority. Oversized/stale/malformed/exhausted reads return bounded typed errors without losing Flowersec session.

# Contract

- Stream NUL-delimited porcelain v2. Reserve token, record, path, heap, process, capture and cache budgets before growth. Key coordination and revisions by filesystem identity.
- `git.getCapabilities` advertises revisioned pages, path/directory status and stash-section diff. `git.listWorkspacePathStatuses` returns rows or directory counts for bounded known paths without descendants.
- One Agent coordinates cancellable topology, active worktrees, ordered locks, fair per-repo reads/writes, epochs, processes and snapshots. Bound handlers/pipes despite escaped descendants.
- Recheck status before deletion. Match reviewed fingerprint of branch/base commits, merge eligibility, repo/worktree identity, dirty path/status sets, ignored summaries, blockers and consent.
- Bound status and `ls-files --others --ignored --exclude-standard --directory --no-empty-directory -z`. Collapse ignored directories without recursion, metadata or checksums. Content-only changes inside reviewed ignored directories or dirty files preserve consent given stable paths, status and identity.

Use cancellable, budgeted shortstat for staged additions/deletions across the entire index regardless of paging. Omit on failure. Binary-only changes and pure renames add zero lines.

## Mutation scope and branch removal

- Resolve section, directory and literal paths before stage/unstage via private NUL-delimited pathspec file. Changes cannot stage conflicts. Preserve conflict stages outside selection.
- Review any linked worktree regardless of origin. Switch primary away before deleting its branch.
- Block both modes with localized `blocking_code` on inaccessible/replaced identity, primary, lock or nested registered worktree (even detached). Lock and topology changes invalidate review.
- Both modes need separate discard consent for tracked/untracked/ignored content. Force only relaxes merge checks; never unlock automatically.

# Boundaries

Git checks remain authoritative. Snapshots convey risk only. External writers are non-transactional. Flowersec owns transport. Exclude non-Git RPCs and escaped processes.

# Evidence

- `redeven:internal/gitrepo/workspace.go`, `mutations.go`, `delete_branch_review.go` - Implementation.
- `redeven:internal/gitrepo/workspace_mutation_scope_test.go`, `delete_branch_topology_test.go` - Real Git isolation, topology, review and consent.
- `redeven:internal/gitrepo/service_e2e_test.go` - RPC deletion from primary and protection of primary itself.
- `redeven:internal/gitrepo/delete_branch_large_worktree_test.go` - Ignored artifacts, consent, content vs path/identity changes.
