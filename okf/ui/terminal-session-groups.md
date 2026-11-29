---
type: UI Contract
title: Terminal session groups
tags: [ui, terminal, groups, activity, workbench, sqlite]
lifecycle: contract
reviewed_at: "2026-11-28"
---
# Summary

Runtime catalogs own groups, session assignments and named views. Activity and Workbench share the Environment projection but keep their own active view and expansion. A name activates a view; its thumbnail can change layout without activating it. Layout changes preserve members, vacancies and selection.

# Contract

## Stores and authority

Open `apps/terminal/{groups,views}.sqlite` before readiness. Reject future, wrong-kind or drifted stores unchanged. Reorder the complete non-Default list atomically; Default stays first.

`terminal_view_catalog` v4 and RPC 2024–2028 own list, put, delete, notifications and atomic batches. Store ID, name, timestamps, SplitWorkspace geometry, occupancy and creating Activity/widget home, even for empty views. Only `empty:true` denotes vacancy. Validate unique nodes, axes, ratios, touched revisions and exclusive session ownership. Limits: 64 views, 32 panes, depth 16, 64 KiB layout, 128-byte IDs and 64-character names. Deleting a view preserves its PTYs.

v1→v2 resolves duplicate session leaves by highest revision, newest creation, then lexical view ID, pruning empty aliases without changing sessions. v2→v3 validates unchanged records and enables vacancies; v3→v4 retains revisions and leaves legacy homes unspecified. Confirmed close promotes the sibling or creates a root vacancy; unsolicited closure vacates without collapsing. Publish catalog before closure notification.

## Projection and UI

Click a view name to activate it or its thumbnail to edit its layout, including an inactive view. The footer targets the active view. Preserve members, vacancies and selection across 2–32 slots. New view offers six named, keyboard-accessible layout icons in its owning window. Selection creates a view with distinct vacancies for drag or explicit launch; dismissal changes nothing.

Every group offers the Environment default, Pi, Codex, Claude Code, OpenCode and executable Runtime shells in one selector. Catalog v8 distinguishes following the default from pinning an explicit shell. `shell_choices:true` opts into discovery from default, system registry and PATH; missing choices remain visible but cannot start. Older clients can edit directories without clearing selections. Changes affect future launches only. Plain shell/split uses the default; agents hand off the PTY once with literal arguments or fail without substitution. Apply the same directory and process permissions on both surfaces. See [session titles](terminal-session-titles.md) for native conversation identity.

Group list clients can additionally request `agent_choices:true`. The shell inventory then includes `installed_agents`, resolved on the Environment PATH using the same executable check as launch, without running the CLIs. An empty array means none; an absent field means unverified. Only confirmed agents are selectable. Hover highlights the full selectable row, keyboard focus adds an outline, and the checkmark identifies the saved choice. A missing agent's row pairs its disabled choice with a separately focusable official installation link; installed rows and the closed field have no install action. Following a guide does not select a program or submit the draft. Returning to the editor window refreshes discovery. Create and change recheck availability; unrelated edits preserve a saved missing program.

Membership uses IDs, never cwd or labels. Suggest the startup directory basename; number only launcher-local conflicts or reserved Default. Preserve typed/saved names. Block an explicit conflict and disambiguate same-name groups by program in actions. v6 migrated settings, names, IDs, revisions and order intact: `scoped_names:true` opts into case-insensitive launcher-local names. Legacy responses use stable globally distinct aliases; edits never write an alias back as the name.

Hydrate only with current-channel Shell access and process permission. On retirement fence replies and retain presentation. Late reads cannot undo moves/deletes. Refresh unknown membership without reassignment. Close/hide members before deleting a group; report specific failures without retrying.

Search group names, paths and session presentation, revealing folded matches temporarily; search views by name. Persist sidebar width per Environment/panel (258px default, 220–480px); overlays resize independently. Floe ResizeHandle supports pointer, arrows and Home/End. Use compact desktop rows, touch targets and stable title width. Group folders/agent marks share a 16px slot (artwork ≤14px); keep aspect, forced-color foreground, ≥3:1 contrast and the [audited Codex gradient](https://github.com/lobehub/lobe-icons/blob/05260484d9f4de68f90cc87a634ae68fa4043efd/src/Codex/components/Color.tsx). Reserve 6px before terminal column one.

Folded/departing rows immediately leave keyboard and pointer navigation. On close, the session and its spacing collapse together; following sessions and group headers slide up once without replaying a reorder. With reduced motion they settle immediately. Preserve exits across disconnect and move existing rows on reorder. Append new views; search preserves local order and clearing restores sort controls. One pending session row keeps focus and animation whichever arrives first, catalog or create receipt; confirmed actions use Runtime ID.

Vacancy New session starts a shell. Its separate scrollable group menu ignores sidebar search; a pick launches the configured program/directory into that vacancy only. Dismissal creates nothing; no fallback to Default. Drag handles do not intercept buttons: session previews track the scaled workspace pointer, groups stay in the sidebar. Split changes placement; group drop changes membership/order without remounting the terminal.

More and context menus expose rename/delete without activation. Move lists other groups only; Split targets the clicked pane in four directions. Support pointer and keyboard; Escape returns to parent. Explicit close collapses immediately, restoring against latest layout on failure. Remove from view vacates without collapse or PTY close.

# Boundaries

No duplicate membership maps, path-inferred groups or unknown→Default assignment. [Workspace](../architecture/env-app-terminal-and-surface-composition.md) owns selection/autosave/rendering.

# Evidence

- redeven:internal/terminal/group_catalog.go
- redeven:internal/terminal/view_catalog.go
