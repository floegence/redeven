---
type: UI Contract
title: Adaptive desktop and mobile navigation
tags: [ui, desktop, layout, navigation, accessibility]
lifecycle: contract
reviewed_at: "2026-12-17"
---
# Summary

Narrow desktop regions use temporary drawers while preserving interaction mode and saved placement. Files/Git starts with its mode switch, omitting a title row and header space. Published field height includes padding and border to align sidebar and single-row toolbar dividers at every scale.

# Contract

## Desktop adaptation
### One interaction mode
Desktop Welcome and bridge-detected Desktop Env App use `mobileQuery: 'not all'`. Desktop browser resizing preserves Activity/Workbench choice and desktop terminal input. Keep hidden toolbar actions reachable.

The 32px Activity, Workbench and Desktop Welcome header includes divider and reserves native controls per edge. Place tabs by dashboard mark, center the [Redi island](flower-activity-companion.md#desktop-header-island) and trail with search/downloads. Use medium labels, raised selection without sliding marker and named icons when narrow. Blank titlebar clicks dismiss Downloads. Restore drag after pointer release by header surfaces. Distinguish compact counts by bars/dot with unclipped labels and full accessible summary. Avoid extra toolbars.

The [conversation status card](flower-thread-sidebar.md#conversation-header) opens a private list or a Close-only draft on confirmed emptiness with creation rights. Plus starts drafts, rows open children, deletion confirms title and Back restores list. Restore each parent's list, child, draft or closed state (default). New conversations focus main composer and stay closed through first reply. Workspace changes reset private navigation.

Animate explicit toggles only. Hold outgoing pane inert during selection. Restore destination layout, rows and composer immediately. Scope reads to selected parent/child until departure.

Align dividers. Size parent once per toggle, keeping transcript, composer and status aligned. Slide wide panes at fixed width over final layout on close. Leading separator drag/arrows set local width independent of directory. Clamp to space, retaining wide preference when narrow panes fill region. Honor reduced motion instantly.

Reuse [public projection](flower-live-timeline.md#bodies-and-transport), tool groups/rows and composer controls/spacing. Read selected child tool versions on open. Above composer show delivery then synchronization until child opens, preferring observed progress. Running shows Stop beside Send or alone on empty input. Empty resumable runs offer button-only Resume. Enter submits or stops as displayed.

### Temporary desktop navigation
Shell, Redi conversations, Files/Git and Terminal sessions each switch to a temporary left drawer below sidebar width plus 480 CSS pixels in their navigation/content region. Preserve resizing, local tree scrolling and accessible desktop dialog title/dismissal. Mobile Close shares the mode row.

Keep toolbar height stable. Report filter count and view in the bottom status bar. Idle path editing submits on Enter, cancels on Escape or blur and adds no header feedback. Preserve accessible pending and error feedback.

See [mobile Shell](#mobile-shell) and [Redi](#mobile-flower) for bottom/side panels.

## Mobile Shell
### Persistent navigation and tools
Ordered tabs scroll horizontally. Use desktop's download manager for counts and failures. Newer panel requests cancel outgoing handoffs.

### Panel boundary and dismissal
One transient state selects closed, plugins, More or a tools subpage. The product owns no drag, snap or persisted geometry.

## Mobile Redi
The bottom Redi tab enters Redi and opens the drawer. Background summaries never toggle it. Restoration respects later focus (especially composer), page scroll and keyboard sessions.

# Boundaries

### Redi welcome
Center the portrait, localized greeting and draft guidance above the composer. Keep the [directory picker](flower-working-directory-navigation.md#header-and-new-conversation-entry-points) label and value in one button with a separate clear action. Narrow desktop regions retain keyboard hints and descriptions. [Starter tasks](flower-setup-and-settings.md#starter-tasks) wrap titles and switch to one column as space contracts. Short panels scroll. Mobile keeps the picker and two compact tasks, offering expansion only when more are available.

Local dialogs omit global aria-modal and initially focus Close over search. Desktop transitions dismiss mobile navigation and restore the framework toolbar in place, preserving the active page.

[Activity companion](flower-activity-companion.md#companion) owns placement, [floating boundary](env-app-floating-layer-order.md) viewport geometry and safe areas.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/FlowerSideConversations.passages.browser.test.tsx` - Parent switch, motion, focus and first send.
- `redeven:internal/envapp/ui_src/src/ui/App.tsx`
- `redeven:internal/envapp/ui_src/scripts/checkHeaderIsland.mjs` - Production geometry and input.
- `redeven:internal/envapp/ui_src/src/ui/widgets/FileBrowserWorkspace.navigation.browser.test.tsx`
