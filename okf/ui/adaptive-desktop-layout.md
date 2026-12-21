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
Desktop Welcome and bridge-detected Env App use `mobileQuery: 'not all'`. Resizing retains Activity/Workbench, terminal input and access to hidden toolbar actions.

Reserve native controls at both edges of the 32px Activity, Workbench and Welcome header including divider. Group tabs by dashboard mark, center [Redi island](flower-activity-companion.md#desktop-header-island) and trail with search/downloads. Use medium labels, named icons when narrow and raised selection without sliding marker. Blank clicks dismiss Downloads. Restore drag on release. Fit bars/dot counts with unclipped labels and accessible summary. Avoid extra toolbars.

The [conversation status card](flower-thread-sidebar.md#conversation-header) opens a private list or, if confirmed empty and writable, a Close-only draft. Plus starts drafts, rows open children, deletion confirms title and Back restores list. Remember list, child, draft or closed (default) per parent. New conversations focus the main composer and stay closed through first reply. Workspace changes reset navigation.

Animate explicit toggles only. Keep outgoing pane inert. Restore destination layout, rows and composer immediately. Read selected parent/child only until departure.

Align dividers, transcript, composer and status. Size parent once per toggle. Slide fixed-width panes over final layout on close. Leading separator drag/arrows set local width independent of directory. Fill narrow regions without losing wide preferences. Reduced motion is instant.

Share [public projection](flower-live-timeline.md#bodies-and-transport), tool groups/rows and composer controls/spacing. Read child tool versions on open. Above composer show delivery then sync until open, favoring observed progress. Show Stop during runs alongside Send when nonempty. Empty resumable runs offer button-only Resume. Enter follows visible Send/Stop.

### Temporary desktop navigation
Shell, Redi conversations, Files/Git and Terminal sessions use a temporary left drawer below sidebar width plus 480 CSS pixels per region. Preserve resizing, tree scrolling and accessible dialog title/dismissal. Mobile Close shares the mode row.

Keep toolbar height stable. Report filter count/view in bottom bar. Idle path edits commit on Enter, cancel on Escape/blur. Omit idle feedback. Keep pending/errors accessible.

See [mobile Shell](#mobile-shell) and [Redi](#mobile-flower) for bottom/side panels.

## Mobile Shell
### Persistent navigation and tools
Scroll ordered tabs horizontally. Share desktop download counts/failures. New requests cancel outgoing handoffs.

### Panel boundary and dismissal
Track only closed, plugins, More or tools subpage. No product drag, snap or saved geometry.

## Mobile Redi
Bottom Redi tab opens Redi and drawer. Summaries cannot toggle it. Restore without disrupting newer focus, scroll or keyboard sessions.

# Boundaries

### Redi welcome
Center portrait, localized greeting and draft guidance above the composer. Put [directory picker](flower-working-directory-navigation.md#header-and-new-conversation-entry-points) label and value in one button with separate Clear. Narrow desktop retains keyboard hints and descriptions. [Starter tasks](flower-setup-and-settings.md#starter-tasks) wrap titles and collapse to one column. Short panels scroll. Mobile shows picker and two compact tasks, expanding only if more exist.

Local dialogs omit global aria-modal and focus Close before search. On desktop return, dismiss mobile navigation and restore toolbar in place on the same page.

[Activity companion](flower-activity-companion.md#companion) owns placement, [floating boundary](env-app-floating-layer-order.md) viewport and safe areas.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/FlowerSideConversations.passages.browser.test.tsx` - Switching, focus and first send.
- `redeven:internal/envapp/ui_src/src/ui/App.tsx`
- `redeven:internal/envapp/ui_src/scripts/checkHeaderIsland.mjs` - Production geometry and input.
- `redeven:internal/envapp/ui_src/src/ui/widgets/FileBrowserWorkspace.navigation.browser.test.tsx`
