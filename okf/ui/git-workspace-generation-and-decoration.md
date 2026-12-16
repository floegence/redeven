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

Require exact revision/path-status/directory-scope/stash-section capabilities for workspace-v1. Retire replies/generations on client change. Avoid unbounded legacy Files reads. Start fresh generation before Workspace scope. Retain committed decorations across bounded replacements. Distinguish index/worktree/untracked/conflict/stash. Invalidate dispatched effects in finally via one bus even on failure, excluding previews/validation. Before Flowersec omit undefined fields while preserving false, empty, literal paths and upstream validation.

Bind actions to directory/section. Total descendants once. Review whole staged index, distinguishing unknown lines from zero. Preview all deletions including branch-only. Block safe/force on worktree blockers before merged checks. Localize primary/locked/nested and retain ignored-only removal/discard checks. Translate public codes without diagnostics. Refresh unknowns for review without replay. Reserved 41304 denotes retired full-tree size limit.

## Diffs and persistence

Share inline/Activity/Workbench/dialog diff owner. Runtime owns first-parent. Persist placement target only. Equal targets retain request, context, expansion and scroll. Keep Workspace paint until authoritative success/empty/error. Never revive snapshots after empty/failure. Clear on client change. Other inspections require fresh summaries. Only confirmed absence settles empty.

## Tree workspace

Move Files/Git buttons via one top-row Portal preserving focus. Use four Floe Tabs with arrow navigation and sliding underline. Hide stale content on activation including Stashes return. Current branch opens inspection. Show contextual sync. Menu owns alternatives and row density.

Choose unified/side-by-side independently of patch/full context. Highlight visible code via Floe, compare words in paired replacements only and copy literal patch. Expand for hunk navigation. Keep scroll and expansion by target/section. Paths reveal files. Retain both panes on narrow screens and refocus selected file.

In All serialize bounded conflict, workspace then staged reads. Refresh nonempty/invalidated groups. Cancel on owner change. Retain rail, scope, filter and draft on failure. Loaded-path filtering hides group mutations. Escape clears. Confirm discard from context menu.

Reveal confirmed moves by observed path/section in All, otherwise prefer adjacent file within group. Cancel on newer selection/scope. Retain other rows and scroll. Cmd/Ctrl+Enter reviews whole index with branch before explicit commit. Inspect stash files inline or floating.

Start collapsed. Combine only inferred single-child chains. Keep actionable directory summaries independent. Collapse all clears forced expansion. Arrows navigate tree/graph. Wide focus previews, double-click opens available current file. Key rows/menu by path, rename, section and stash. Fence expanded pages by client/repo/worktree/generation/section/path/revision. Refresh expanded pages from zero over retained paint. Clear on client/repo change. Refresh stale revisions without effects. Retry exact page. Keep unread folders navigable. Native two-axis scroll excludes toolbar/draft/diff and survives width/mode changes.

## Presentation

Separate status, focus and text selection. Select by full-row tint and weight without leading marks. Keep long-path actions accessible. Measure one connector graph. Retire filtered/replaced targets and replace branch list on refresh. Show disabled reasons immediately. Require ≥4.5:1 warning/danger contrast and ≥44px coarse targets. Delete lists consequences, takes one confirmation name, discloses diagnostics and locks edits/dismissal while pending. Skip tab/tree/hunk/pane motion on reduced motion.

# Boundaries

Revision grants read consistency only. Cancellation leaves effects uncertain. Persistence conveys neither freshness nor new inline/stash semantics. Exclude non-Git allocations. Theme hue and Current cannot replace status or selection.

# Evidence

Widget GitWorkspaceTree/model,Redesign,FileBrowserWorkspace.navigation,Diff/Changes/Delete/Visual/HistoryModeSwitch and RemoteFileBrowser.paths browser tests cover bounded reads,31RPC encoding,fences,native control identity,drafts/scroll,29-theme contrast across two surface styles,geometry/focus/locales. Built checkGitInteractionElectron.mjs covers built-renderer stage and unstage continuity, totals, collapse, branch diffs, navigation, stash spacing and owned cleanup.
