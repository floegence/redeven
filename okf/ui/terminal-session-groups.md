---
type: UI Contract
title: Terminal session groups
tags: [ui, terminal, groups, activity, workbench, sqlite]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Runtime catalogs own groups, assignments and named views; Activity/Workbench share environment projection with local expansion/active view. View thumbnail opens layout picker, name activates; footer targets active view, row picker may change inactive view.2–32 slot choices preserve members/vacancies/selection.

# Contract

## Stores and authority
Open versioned apps/terminal/groups.sqlite and views.sqlite before readiness; future/wrong-kind/drifted state stays unchanged. Atomically reorder full non-Default list; Default stays zero.

Thumbnails omit visible labels but keep accessible names/keyboard.

New view opens six unframed layout icons for single, two columns, two rows, three columns, main left and grid. Tooltips and accessible names identify each option. In Workbench the picker belongs to its terminal window even while a shell has focus. Choosing a template saves and selects a view with a distinct vacancy in every pane. Each vacancy accepts an existing session by drag or starts one session on explicit request. Dismissing the picker preserves the selection.

Views use terminal_view_catalog v4 and RPC2024–2028 for list, put, delete, notifications and atomic batches. New records retain their creating Activity or widget home even after the last pane is vacated. Migration from v3 preserves every record and revision with an unspecified home. The catalog stores ID, name, published SplitWorkspace geometry, occupancy and timestamps. Only `empty:true` means vacancy. Limits are 64 views, 32 panes, depth 16, 64 KiB layouts, 128-byte IDs and 64-character names. Validate unique nodes, axis and ratio. Check touched revisions and unique session ownership atomically. Deleting a view preserves PTYs.

Contiguous v1→v2 keeps session in highest-revision view, then newest creation, then lexical ID; prune older duplicate leaves/empty aliases without modifying sessions. v2→v3 validates existing records unchanged and enables vacancies. A confirmed deletion atomically removes the owned leaf and promotes its sibling, or leaves a fresh root vacancy when no sibling exists. An unrequested closure vacates the slot without collapsing the split. The Runtime emits the updated catalog before the closure notification. Invalid stores remain untouched.

## Projection and UI
Navigation calls collection Groups. Icon-only plus matches Views with New group tooltip/name; scoped New session in {group} remains. Editors call default path Startup directory; membership never implies cwd.

Each group, including Default, can bind Shell, Pi, Codex, Claude Code or OpenCode. Group catalog v2 migrates existing groups to Shell. Version 4 adds OpenCode and preserves existing group IDs, settings, order and catalog revision. Saving a group only records its settings. The group plus requests its current program and directory from the Environment. An explicit shell action, a split or an old client still opens a shell. Moving a terminal or editing its group does not relaunch it. Missing executables fail without creating an unrelated shell. The same process permission and directory scope apply on both surfaces.

OpenCode launches the native `opencode` executable on the Environment PATH. Its sessions use their terminal names. OpenCode uses the same window title prefix for plugin routes and named sessions. The conversation-label option is available for Pi, Codex and Claude Code.

Group catalog v3 adds an opt-in conversation label for new PTYs (off for migrated groups). Activity and Workbench share the same projection: native name, then first-message preview if supplied, then the session's stable short name. A group edit never restarts a live CLI. The Environment starts one native process without a model proxy. Qualified Pi installations can publish bounded asynchronous session snapshots; qualified Codex installations can publish run state and thread title through their native window title setting for that launch only. Claude's process-scoped record is used only when identity and freshness can be verified. Unsupported signals stay unknown. Never infer a session from screen text, shared-directory timing or private thread history. Metadata has no filesystem authority; no global hooks or project configuration are installed. Bindings survive runtime restart; PTYs do not.

Pi and Codex integrations identify the installed package by its declared executable entrypoint, independently of its release version. Pi publishes its session name or first-message preview. With labels off it reads neither. Codex publishes the current thread title through its native window title. An unnamed thread UUID falls back to the terminal name. Claude Code supplies user-assigned and automatic names through the verified interactive process record. Directory-derived and collision names clear the label. Launcher setup has a 150 ms budget. On timeout the original CLI launches once. Loss of readable metadata clears stale presentation without restarting the PTY.

One provider owns membership/order. Sessions/groups/views wait for current-channel Shell access and process permission, not transport/cache alone. Restored access hydrates; retirement fences replies and retains presentation. Late replies cannot undo moves/deletes; unknown groups refresh without reassignment. Deletion closes/hides members first; failures name sessions without guessed success/retry.

Search groups/paths/session presentation, temporarily reveal folded matches; views search names. Sidebar defaults258px, persists per environment/panel220–480px and reserves space. Floe ResizeHandle owns drag; arrows/Home/End keyboard; overlays have independent width.

Search/refresh replaces Quick switch. Desktop rows32px, larger mobile targets. The editor's Floe select shows the program icon in the field and beside each choice. After the disclosure, a group shows one leading icon: the bound agent's mark, or an open/closed folder for Shell. Rounded fill-selected session tiles, no rail. No view/group count badges; paths tooltip, secondary actions menu. Close visible hover/focus/touch; desktop24px actions/compact gap/indent, empty activity no title width. Reveal without title shift.

The editor suggests the program name for an agent group (for example `Pi`) or the directory basename for a shell group. Only a name collision adds a number (`Pi 2`). A typed name or existing name never follows directory or program changes. Different launchers can share a directory without sharing membership.

Group disclosure and its chevron move together and can reverse mid-transition. Folding immediately removes children from keyboard and pointer interaction. Reduced motion switches states without animation. Each terminal pane reserves only 6px before the first column; the terminal grid measures the remaining width.

View, group and session rows open and close space as they appear and disappear. Departing rows immediately leave keyboard and pointer navigation. Reordering moves the existing rows to their new slots. Drag a view name or use Move up or Move down in its actions menu. View order is a local preference for that environment and panel. New views append, search preserves order, and clearing the search restores sorting controls.

Creating a session opens one row. The pending row keeps its button, focus and animation as the session appears in the catalog and the create reply arrives, in either order. Rows below move down once. Actions on the confirmed row use the runtime session ID.

In a vacant view pane, New session starts a shell as before. Its adjacent menu lists saved groups independently of sidebar search. Opening or dismissing the menu leaves the split button stationary. Long lists scroll beside the trigger without covering it. Hover and keyboard focus keep labels readable against the terminal palette, independent of shell colors, with compact desktop rows and 44px touch targets. Choosing a group starts its configured program in its startup directory and fills only that vacancy. Dismissing the menu creates nothing; an unavailable group is never replaced with Default.

Group and session marks share a 16px slot with at most 14px of artwork, independent of the larger drag target. Preserve the mark's aspect ratio without an avatar tile. Claude keeps its SVG ink, Codex uses its audited silhouette with the [brand gradient stops](https://github.com/lobehub/lobe-icons/blob/05260484d9f4de68f90cc87a634ae68fa4043efd/src/Codex/components/Color.tsx), and Pi uses the coral, blue and yellow pixel arrangement from the 1.5.2 CLI header. Forced colors use the system foreground. Browser acceptance checks visible bounds and at least 3:1 contrast against the rendered adjacent surface.

Rows/icons drag separately from buttons. Session preview follows scaled Workbench pointer; group preview stays sidebar. Split changes placement, group target membership/order. Metadata never remounts Runtime.

A view row's context menu offers the same rename and delete commands as More without activating the view. A session's Move to group submenu lists only other groups. The terminal surface's Split pane submenu splits the clicked pane left, right, above or below. Both submenus open by hover, click or keyboard; Escape returns to the parent menu.

Explicitly closing a session collapses its pane immediately; siblings expand without waiting for the Runtime. The last pane becomes a vacancy. A failed close restores the pane against the latest saved layout. Remove from view instead releases the owning slot without collapsing it or closing the PTY.

# Boundaries

No duplicate membership maps, path-inferred groups or unknown→Default assignment. [Workspace](../architecture/env-app-terminal-and-surface-composition.md) owns selection/autosave/rendering.

# Evidence

- redeven:internal/terminal/group_catalog.go
- redeven:internal/terminal/view_catalog.go
