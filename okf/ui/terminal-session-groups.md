---
type: UI Contract
title: Terminal session groups
tags: [ui, terminal, groups, activity, workbench, sqlite]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Runtime catalogs own terminal groups, session membership and named views. Activity and Workbench share Environment data with local selection and expansion. Names activate views. Thumbnails edit layouts without activation or losing members, vacancies or selection.

# Contract

## Stores and authority

Open `apps/terminal/{groups,views}.sqlite` before readiness. Reject future, wrong-kind or drifted stores unchanged. Reorder all non-Default groups atomically after Default.

`terminal_view_catalog` v4 and RPC 2024–2028 own list, put, delete, notifications and atomic batches. Store ID, name, times, SplitWorkspace geometry, occupancy and Activity/widget origin even when empty. Only `empty:true` marks vacancy. Validate unique nodes, axes, ratios, touched revisions and exclusive sessions. Limit scope to 64 views, each to 32 panes, depth 16 and 64 KiB layout. Limit IDs to 128 bytes and names to 64 characters. Delete preserves PTYs.

Scope requests, snapshots and events by `project_id` even when empty. Omit for shared Activity/Workbench. Exact `widget:project-<UUID>` home retains Project ownership without members. Authorize Project, match homes/groups on write and verify ownership on delete. Never move Project sessions through Workbench. Publish affected scope to authorized subscribers only. Ignore foreign events and reject mismatched replies.

v1→v2 keeps duplicate session leaf by highest revision, newest creation then lexical view ID. Prune empty aliases without changing sessions. v2→v3 validates unchanged records and enables vacancies. v3→v4 preserves revisions, leaving legacy homes unspecified. Confirmed close promotes sibling or vacates root. Unsolicited close vacates in place. Publish catalog before closure.

## Projection and UI

Footer edits active view (2–32 slots). New offers six named keyboard layouts in owner window. Selection creates distinct drag/launch vacancies. Dismissal creates nothing.

Group catalog v8 separates Environment default from pinned shells. Offer Pi, Codex, Claude Code, OpenCode and executable Runtime shells. `shell_choices:true` discovers default, registry and PATH. Disable missing choices. Preserve choices on legacy directory edits. Apply on future launches only. Plain shell/split uses default. Hand agents PTY once with literal arguments or fail. Share directory/process permissions. [Session titles](terminal-session-titles.md) defines native identity.

`agent_choices:true` adds `installed_agents` via Environment PATH launch checks without CLI invocation. Empty means none, absent unverified. Enable confirmed agents only. Highlight row on hover, outline focus and check saved choice. Only missing rows get separate focusable official install links without selection/submission. Refresh on return. Recheck creation/change. Preserve missing choices on unrelated edits.

Suggest startup basename. Number only launcher-local conflicts and reserved Default. Keep typed/saved names. Reject explicit conflicts. Label actions by program. v6 preserves settings, names, IDs, revisions and order. `scoped_names:true` enables case-insensitive launcher-local names. Expose stable global aliases to legacy clients without persisting.

Hydrate with current Shell access and process permission. On retirement fence replies and retain presentation. Protect moves/deletes from late reads. Refresh unknown membership without reassignment. Close/hide members before group deletion. Report specific failures without retry.

Search groups, paths and sessions with temporary reveal, views by name. Store Environment/panel width (258px default, 220–480px). Resize overlays separately. Floe ResizeHandle supports pointer/arrows/Home/End. Use compact desktop rows, touch targets and stable titles. Fit folders/agent marks in 16px (art ≤14px), preserving aspect, forced-color foreground, ≥3:1 contrast and [Codex gradient](https://github.com/lobehub/lobe-icons/blob/05260484d9f4de68f90cc87a634ae68fa4043efd/src/Codex/components/Color.tsx). Leave 6px before first column.

Disable folded/exiting rows immediately. Collapse session with gap and slide successors once (instant for reduced motion). Retain exits across disconnect and identity on reorder. Append views. Search preserves order and hides sorting. Keep one focused animated pending row regardless of receipt order. Confirm by Runtime ID.

Vacancy New session starts shell. Independent scrolling group menu ignores search and launches exact program/directory there only. No dismissal launch or Default fallback. Keep drag handles clear of buttons. Session previews follow scaled pointer, groups stay in sidebar. Split changes placement, group drop membership/order without remount.

More/context rename/delete without activation. Move lists other groups. Split clicked pane four ways. Support pointer/keyboard and Escape to parent. Explicit close collapses immediately. Restore latest layout on failure. Remove vacates without collapse or PTY close.

## Redi beside a terminal

[Redi](../../internal/envapp/ui_src/src/ui/widgets/TerminalRediPane.tsx) belongs to one session/panel. Preview, Escape and moves preserve mounted terminal. Float at same size. Apply terminal palette across chat, composer, picker and overlays, retaining focus/draft. Projects reuse role conversation.

Both headers split clicked leaf four ways. Keep drafts, threads and grants with source. Focus the new shell only if the user stayed on the split control.

Validate desktop splits before launch/save. Explain disabled directions. Clamp drag at descendant minima, preserving nested ratios. Shrink to tabs, restoring tree when it fits. Mobile always uses tabs.

On narrowing move optional controls to More before wrapping. Stack tight labels above controls. Keep Send inside trailing edge and retain focus/draft.

# Boundaries

Avoid duplicate membership maps, path inference or unknown→Default assignment. [Workspace](../architecture/env-app-terminal-and-surface-composition.md) owns selection/autosave/rendering.

# Evidence

- redeven:internal/terminal/group_catalog.go
- redeven:internal/terminal/view_catalog.go
