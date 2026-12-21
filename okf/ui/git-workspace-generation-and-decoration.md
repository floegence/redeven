---
type: UI Contract
title: Git workspace generations, diffs and visual state
tags: [ui, git, files, state, interaction]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Fence Git inventory, diffs and decorations by capability, repository and generation. Files navigates independently. Keep shell, painted content and drafts through local failures until authoritative replacement. Encode effects and nested references as JSON only.

# Contract

## Generations and effects

Require exact workspace-v1 revision/path-status/directory-scope/stash-section capabilities. Retire client generations/replies on switch. Avoid unbounded legacy Files reads. Refresh generation before Workspace scope. Retain decorations during bounded replacement. Distinguish index/worktree/untracked/conflict/stash. Invalidate dispatched effects in finally via one bus, excluding previews/validation. Omit undefined fields before Flowersec, preserving false, empty, literal paths and upstream validation.

Bind directory/section actions. Count descendants once. Review whole index, separating unknown from zero lines. Preview all deletions including branch-only. Block safe/force on worktree blockers before merge checks. Localize primary/locked/nested, retain ignored-only checks. Translate public codes without diagnostics. Refresh unknowns without replay. Reserve 41304 for retired full-tree limit.

## Diffs and persistence

Share one inline/Activity/Workbench/dialog diff owner. Runtime owns first-parent. Persist placement target only. Equal targets retain request/context/expansion/scroll. Retain Workspace paint until authoritative success/absence/error. Never revive empty/failed snapshots. Clear on client change. Other inspections need fresh summaries.

## Tree workspace

Move Files/Git buttons through one top-row Portal retaining focus. Use four arrow-navigable Floe Tabs with sliding underline. Hide stale content on activation including Stashes return. Current branch opens inspection. Show contextual sync. Menu owns alternatives/density.

Separate unified/split choice from patch/full context. Floe highlights visible code. Compare words only in paired replacements. Copy literal patch. Expand for hunk navigation. Preserve scroll/expansion per target/section. Paths reveal files. Retain both panes and refocus selection when narrow.

In All serialize bounded conflict, workspace then staged reads. Refresh nonempty/invalidated groups. Cancel on owner change. Retain rail/scope/filter/draft on failure. Loaded-path filter hides group mutations. Escape clears. Confirm context discard.

Reveal confirmed moves by path/section in All, else prefer adjacent group file. New selection/scope cancels. Retain other rows and scroll. Cmd/Ctrl+Enter reviews whole index and branch before explicit commit. Inspect stashes inline or floating.

Start collapsed. Combine only inferred single-child chains. Keep actionable summaries separate. Collapse all clears forced expansion. Arrows navigate tree/graph. Wide focus previews, double-click opens available current file. Key rows/menu by path/rename/section/stash. Fence expanded pages by client/repo/worktree/generation/section/path/revision. Refresh from zero over retained paint. Clear on client/repo change. Refresh stale revisions without effects. Retry exact page. Keep unread folders navigable. Native two-axis scroll excludes toolbar/draft/diff and survives resize/mode change.

## Presentation

Separate status, focus and text selection. Select by full-row tint/weight without leading marks. Keep long-path actions accessible. Measure one connector graph. Retire filtered/replaced targets and refresh whole branch list. Explain disabled actions immediately. Require ≥4.5:1 warning/danger contrast, ≥44px coarse targets. Delete lists consequences, confirms one name, discloses diagnostics and locks edits/dismissal while pending. Skip tab/tree/hunk/pane motion for reduced motion.

# Boundaries

Revision guarantees read consistency only. Cancellation leaves effects uncertain. Persistence adds no freshness or inline/stash semantics. Exclude non-Git allocations. Hue and Current cannot replace status/selection.

# Evidence

GitWorkspaceTree/model, Redesign, FileBrowserWorkspace.navigation, Diff/Changes/Delete/Visual/HistoryModeSwitch and RemoteFileBrowser.paths test bounded reads, 31RPC encoding, fences, control identity, drafts, scroll, geometry, focus, locales and contrast in 29 themes/two styles. `checkGitInteractionElectron.mjs` checks built stage/unstage, totals, collapse, branch diffs, navigation, stash spacing and cleanup.
