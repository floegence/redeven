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

Each group, including Default, has one flat program selector: the Environment's default shell (with its current name), Pi, Codex, Claude Code, OpenCode, then only the explicit shells reported by that Runtime. The selected field and its menu row use the same mark; following the default shows the current shell's mark without pinning it. Saving only sets the next group launch. Moving a terminal or editing its group does not relaunch it. Plain shell actions and splits use the Environment default. Agents use that default to hand off the PTY once with literal arguments. Unsupported handoff or missing executables fail without a substitute. The same process permission and directory scope apply on both surfaces.

Catalog v8 preserves IDs, settings, revision and existing names. A saved explicit shell name is distinct from following the default, even when both resolve to the same executable. The Runtime discovers executable shells from its configured default, system registry and known shells on PATH; a missing saved shell remains visible but cannot start. `shell_choices:true` requests the inventory and explicit choices. Older clients see compatible names and may edit a directory without clearing the shell selection.

New groups enable titles. Selecting an agent enables titles; Pi also selects its editable first-message fallback. Reopening a group preserves choices. Options apply to new sessions. The session menu's manual title follows the live terminal across views and reconnects. Clearing it restores automatic display without erasing a saved conversation name. Automatic labels prefer the native name, enabled preview, window title, then terminal name. The CLI starts once. Optional metadata setup has a 150 ms budget.

A nonempty manual edit also attempts to rename a verified local Claude conversation using the official Python Agent SDK's `rename_session`. The Runtime uses `python3` on its PATH, or `REDEVEN_CLAUDE_SDK_PYTHON` set to an absolute interpreter path with `claude-agent-sdk` installed in that environment. Nothing is installed automatically. A stale editor, changed foreground identity, missing SDK, or timeout leaves the Runtime label usable. No PTY input, model request or second Claude session is used. Other CLIs retain their own saved names.

Selecting Claude Code in the group editor preselects quota-backed naming for missing titles. Manage it under the group's existing More → Edit group menu; only Claude groups offer the checkbox. Saving an unchecked box keeps naming off; catalog v9 preserves existing Claude choices and clears legacy Shell naming without disabling native titles. Older clients that omit the permission do not enroll a group. On macOS and Linux, local Claude and shell terminals opened with title display enabled carry a session plugin. Changing naming in their current group takes effect without a relaunch: off skips the helper; on permits a future `UserPromptSubmit`, never replaying earlier messages. Even a one-word greeting can get a model-generated opening title. Later prompts may refine that title until the model identifies a concrete topic; a topic title needs no further naming calls. A fresh Runtime grant for the verified foreground conversation allows an async tool-disabled, nonpersistent `claude -p` call with a bounded prompt excerpt using the CLI's account and quota. The original PTY, Claude history and global configuration are unchanged. The Runtime caches the title and its opening/topic status by Claude profile and conversation ID; manual and native names win. Unsupported hooks, declined grants, quota errors and timeouts leave the terminal usable. No Flower configuration is involved.

Direct Pi uses its declared entrypoint and per-launch extension. In a title-enabled Redeven shell, `pi --extension "$REDEVEN_PI_EXTENSION" --session <id>` loads the same observer for that invocation. Plain `pi --session <id>` uses Pi's own configured extensions. Claude Code publishes verified interactive process records. OpenCode's TUI plugin reads the active session route and its native name, and clears the label on leaving the route. A preconfigured `OPENCODE_TUI_CONFIG` takes precedence. Shell observation binds a private record or verified Claude record to the live PTY foreground process group and local context revision. Shell previews are disabled.

Title-enabled OpenCode groups load the observer through the 2.x CLI-only `./tui` package interface, preserving the effective ordered plugin list, options and config directory. Unreadable settings are not replaced. A Codex group with default title settings requests `thread-name` for that launch only; explicit local title settings, including an empty list, are left alone. Shell-launched CLIs keep their own window formatting. Window titles are display text, not conversation identity. Floeterm exposes OSC 0/2 independently of rendered text. A local shell title belongs to its current command and context; exit, context change or an empty title releases it. No observer parses screen text, strips separators, writes global settings or guesses a thread by directory or recency. Existing PTYs retain their launch settings.

One provider owns membership/order. Sessions/groups/views wait for current-channel Shell access and process permission, not transport/cache alone. Restored access hydrates; retirement fences replies and retains presentation. Late replies cannot undo moves/deletes; unknown groups refresh without reassignment. Deletion closes/hides members first; failures name sessions without guessed success/retry.

Search groups/paths/session presentation, temporarily reveal folded matches; views search names. Sidebar defaults258px, persists per environment/panel220–480px and reserves space. Floe ResizeHandle owns drag; arrows/Home/End keyboard; overlays have independent width.

Search/refresh replaces Quick switch. Desktop rows32px, larger mobile targets. The editor's Floe select shows the program icon in the field and beside each choice. After the disclosure, a group shows one leading icon: the bound agent's mark, or an open/closed folder for Shell. Rounded fill-selected session tiles, no rail. No view/group count badges; paths tooltip, secondary actions menu. Close visible hover/focus/touch; desktop24px actions/compact gap/indent, empty activity no title width. Reveal without title shift.

The editor suggests the startup directory basename for every launcher. Only a conflict within that launcher (or the reserved `Default`) adds a number. Typed and saved names never follow directory or program changes. While editing, an explicit conflict blocks saving and identifies the existing group. Saving and closing do not announce a conflict with the group just saved. Same-name groups show their programs in the sidebar, vacancy and move menus, and delete confirmation. Membership always uses group IDs, never names or paths.

Catalog v6 scopes case-insensitive names to the default launcher, including Shell. Migration preserves names, IDs, order, settings and revision. List, create, update and reorder requests opt in with `scoped_names:true`; absent that flag the unchanged response shape uses stable globally distinct names. Legacy clients may edit settings without writing their compatibility name back as the actual name. Reordering, changing another group or reopening the store does not reassign these names.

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
