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

- Incrementally read NUL-delimited porcelain v2 and reserve token/record/path/heap/process/capture/cache capacity before growth. Filesystem identity prevents recreated paths inheriting old coordination or revisions.
- `git.getCapabilities` advertises revisioned pages, path/directory status and stash-section diff. `git.listWorkspacePathStatuses` accepts bounded known paths and returns rows or directory counts without descendant arrays.
- One Agent Git runtime coordinates cancellable topology, active worktrees, canonical lock order, fair per-repository reads/writes, epochs, process admission and snapshots. Escaped process-group descendants never justify unbounded handlers/pipes.
- Review and deletion use the same fingerprint: branch/base commits, merge eligibility, repo/worktree identity, dirty path/status sets, ignored summaries, blockers and consent. Reread Git status before execution.
- Use bounded status and `ls-files --others --ignored --exclude-standard --directory --no-empty-directory -z`; collapse ignored directories. No recursive inventory or file metadata/content checksum. Discard consent includes ignored data; edits within reviewed ignored directories or already-dirty files preserve consent unless path/status sets or identities change.

Repository summaries expose optional whole-index staged additions/deletions from a budgeted, cancellable Git shortstat read. Directory paging never narrows those totals. Binary-only and pure rename changes have zero text-line deltas; failed reads omit statistics. External index writers remain non-transactional.

## Mutation scope and branch removal

- Stage/unstage resolve the requested section, directory and literal paths first. Execute only those resolved paths through a private NUL-delimited pathspec file; a changes action cannot stage conflicts, and unstaging cannot clear conflict stages outside its selection.
- A linked worktree may be removed after review regardless of where it was created; the primary worktree cannot. Switch primary off a feature branch before deleting that branch.
- Inaccessible/changed identity, primary/locked targets or nested registered worktrees (including detached) block safe and force with a localized `blocking_code`. Lock/topology changes invalidate review.
- Both modes need separate discard consent for tracked/untracked/ignored content. Force only relaxes merge checks; never unlock automatically.

# Boundaries

Git remains authoritative; snapshots are read models and consent covers risk, not exact bytes. Normal Git checks still apply; external writers are non-transactional. Flowersec owns transport lifecycle; non-Git RPCs and escaped OS processes remain out of scope.

# Evidence

- `redeven:internal/gitrepo/workspace.go`, `mutations.go`, `delete_branch_review.go` - Inventory and mutation implementation.
- `redeven:internal/gitrepo/workspace_mutation_scope_test.go`, `delete_branch_topology_test.go` - Real Git section isolation, primary/linked/locked/nested topology, stale reviews and discard consent.
- `redeven:internal/gitrepo/service_e2e_test.go` - RPC/router deletion from the primary directory and rejection of primary-worktree removal.
- `redeven:internal/gitrepo/delete_branch_large_worktree_test.go` - Large ignored artifacts, stable consent across content-only/build changes, rejection of changed path sets or replaced worktrees, and explicit discard authorization.
