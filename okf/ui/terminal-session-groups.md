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

Open `apps/terminal/{groups,views}.sqlite` before readiness. Reject future, wrong-kind or drifted stores unchanged. Reorder the complete non-Default list atomically; Default stays first.

`terminal_view_catalog` v4 and RPC 2024–2028 own list, put, delete, notifications and atomic batches. Store ID, name, timestamps, SplitWorkspace geometry, occupancy and creating Activity/widget home, even for empty views. Only `empty:true` denotes vacancy. Validate unique nodes, axes, ratios, touched revisions and exclusive session ownership. Allow 64 views per scope, 32 panes per view, depth 16, 64 KiB layout, 128-byte IDs and 64-character names. Deleting a view preserves its PTYs.

Scope each request, snapshot and change event by `project_id`, including empty lists. Omit it for the shared Activity and Workbench catalog. The exact `widget:project-<UUID>` home retains Project ownership even without members. Authorize the Project and require matching homes and session groups for writes. Check existing ownership on delete. Never move a Project session through Workbench. Publish only the affected scope to authorized subscribers. Ignore other scopes' events and reject mismatched replies.

v1→v2 resolves duplicate session leaves by highest revision, newest creation, then lexical view ID, pruning empty aliases without changing sessions. v2→v3 validates unchanged records and enables vacancies; v3→v4 retains revisions and leaves legacy homes unspecified. Confirmed close promotes the sibling or creates a root vacancy; unsolicited closure vacates without collapsing. Publish catalog before closure notification.

## Projection and UI

Footer edits active view. Support 2–32 slots. New view offers six named keyboard-accessible layouts in owner window. Selection creates distinct vacancies for drag or launch. Dismissal creates nothing.

Group catalog v8 distinguishes following Environment default from pinned shells. Offer Pi, Codex, Claude Code, OpenCode and executable Runtime shells. `shell_choices:true` discovers default, system registry and PATH. Disable missing choices visibly. Older directory edits preserve choices. Apply only to future launches. Plain shell/split uses default. Hand agents the PTY once with literal arguments or fail. Share directory/process permissions. [session titles](terminal-session-titles.md) owns native identity.

`agent_choices:true` adds `installed_agents` from Environment PATH using launch checks without invoking CLIs. Empty means none, absent unverified. Enable confirmed agents only. Highlight full row on hover, outline focus and check saved choice. Only missing rows have separate focusable official install links. Opening guide neither selects nor submits. Refresh on window return and recheck on create/change. Preserve missing choices on unrelated edits.

Suggest startup directory basename. Number launcher-local conflicts and reserved Default only. Preserve typed/saved names. Reject explicit conflicts. Disambiguate actions by program. v6 retains settings, names, IDs, revisions and order. `scoped_names:true` enables case-insensitive launcher-local names. Legacy responses expose stable global aliases without writing them back.

Hydrate only with current-channel Shell access and process permission. On retirement fence replies and retain presentation. Late reads cannot undo moves/deletes. Refresh unknown membership without reassignment. Close/hide members before deleting a group; report specific failures without retrying.

Search group names, paths and sessions with temporary reveal, views by name. Persist width per Environment/panel (258px default, 220–480px). Resize overlays separately. Support pointer/arrows/Home/End via Floe ResizeHandle. Use compact desktop rows, touch targets and stable title width. Fit folders/agent marks in 16px (artwork ≤14px) with preserved aspect, forced-color foreground, ≥3:1 contrast and [audited Codex gradient](https://github.com/lobehub/lobe-icons/blob/05260484d9f4de68f90cc87a634ae68fa4043efd/src/Codex/components/Color.tsx). Leave 6px before column one.

Immediately disable folded/exiting rows. Collapse closed session and gap together. Slide following rows once, immediately in reduced motion. Retain exits across disconnect and identity on reorder. Append views. Search preserves order and hides sort controls. Keep one focused animated pending row regardless of catalog/receipt order. Confirmed actions use Runtime ID.

Vacancy New session starts shell. Separate scrollable group menu ignores sidebar search and launches exact program/directory there only. No dismissal launch or Default fallback. Drag handles spare buttons. Session previews follow scaled pointer, groups stay in sidebar. Split changes placement. Group drop changes membership/order without terminal remount.

More/context rename and delete without activation. Move offers other groups. Split clicked pane four ways. Support pointer/keyboard and Escape to parent. Collapse immediately on explicit close, restoring latest layout on failure. Remove from view vacates without collapse or PTY close.

## Redi beside a terminal

[Redi](../../internal/envapp/ui_src/src/ui/widgets/TerminalRediPane.tsx) belongs to one session and panel. Preview, Escape and moves keep the terminal mounted. Floating preserves size. Apply its palette throughout chat, composer, picker and overlays without losing focus or draft. Projects reuse their role conversation.

Both headers split four ways. Split only the clicked leaf. Keep Redi drafts, threads and grants with the source. Focus the new shell only if the user stayed on the split control.

Check desktop splits before launch or save. Explain disabled directions. Stop drags at descendant minima, preserving nested ratios. Switch to tabs on shrink and restore the same tree when it fits. Mobile always uses tabs.

When Redi narrows, move optional controls into More before wrapping. Stack menu labels above controls in tight spaces. Keep Send inside at the trailing edge. Preserve focus and draft on resize.

# Boundaries

No duplicate membership maps, path-inferred groups or unknown→Default assignment. [Workspace](../architecture/env-app-terminal-and-surface-composition.md) owns selection/autosave/rendering.

# Evidence

- redeven:internal/terminal/group_catalog.go
- redeven:internal/terminal/view_catalog.go
