---
type: UI Contract
title: Adaptive desktop and mobile navigation
tags: [ui, desktop, layout, navigation, accessibility]
lifecycle: contract
reviewed_at: "2026-12-08"
---
# Summary

Desktop and mobile remain distinct interaction modes; narrow desktop regions use temporary drawers without rewriting saved placement. Files/Git navigation begins with its mode switch, without a separate Files title row or reserved header space. The switch uses the published field height, including its border and padding, so the sidebar and single-row file toolbar dividers align at every interface scale.

# Contract

## Desktop adaptation
### One interaction mode
Desktop Welcome and Desktop-hosted Env App configure `mobileQuery: 'not all'`; the Env App recognizes its native host through the existing Desktop bridge.

Resizing a desktop browser cannot rewrite its saved Activity/Workbench choice or activate mobile terminal input.

A hidden toolbar action must retain an explicit reachable entry.

Activity, Workbench and Desktop Welcome use a 32px desktop header including its divider. Workspace tabs sit beside the dashboard mark, the [Flower island](flower-activity-companion.md#desktop-header-island) sits at the window center, and command search and downloads sit at the trailing edge. Each edge reserves only its own native controls. The selected tab uses Floe's raised surface without a sliding marker; both labels keep the same medium weight. Tabs become named icons in narrow headers. While Downloads is open, a click on blank titlebar space dismisses it; native dragging resumes when no header surface needs pointer input. In a compact island, activity bars and the unread dot distinguish counts without clipping their labels; the trigger retains the full accessible summary. Other pages and mobile navigation do not gain a second toolbar.

The parent’s [conversation status card](flower-thread-sidebar.md#conversation-header) opens the private side conversation list. The trailing plus opens and focuses a draft when creation is available. First send creates the child. A shared connector groups its children. Titles wrap across the full row for up to three lines. Status, recency and the separate delete action sit below the title. Opening a row enters that child. Deletion confirms the selected title. In a child or draft, the leading arrow returns to its list. The trailing close button dismisses the pane from either view. Switching between eligible parents keeps the pane open and restores each parent’s list, child or draft. Starting a new conversation dismisses the pane and focuses the main composer. The pane stays closed through the first reply. An explicit dismissal persists across selection. Changing workspace clears private navigation state.

The side header divider aligns with the parent’s. Wide panes reveal at their reading width as the parent makes room. Their leading separator supports dragging and arrow keys, with a local width preference independent of the conversation directory. Available space limits the displayed width. Narrow panes occupy the full region and preserve the wide preference. Reduced motion opens either layout immediately.

The private transcript shares the main conversation’s thinking disclosure, tool groups and tool rows. Opening a tool reads its versioned details in the selected child. The indicator above the private composer shows delivery immediately, then synchronization while the admitted child opens. Observed run progress takes precedence. Its spacing from the private composer matches the main status row and composer. Both composers share the textarea and primary action controls. During a run, Stop occupies the empty composer and sits beside Send when the user adds content. An empty composer offers Resume for a resumable execution. Resume requires explicit button activation. Enter in the editor submits or stops according to the displayed state.

### Temporary desktop navigation
Shell, Flower conversations, Files/Git navigation, and Terminal sessions measure their own shared navigation/content region. When that region cannot fit the current sidebar width plus 480 CSS pixels of main content, the sidebar becomes a transient left side drawer.

The mobile close action shares that row; desktop drawers retain their accessible dialog title and dismissal. Sidebar resizing and local tree scrolling remain available.

File filtering and entering or leaving idle path editing never add header feedback or change toolbar height. The shared bottom status bar owns the filtered item count and view indicator. Path editing keeps Enter submission, Escape cancellation, and blur cancellation without an instruction row; pending navigation and errors retain their accessible header feedback.

Mobile navigation retains its product-specific bottom/side panel behavior under the [mobile Shell](#mobile-shell) and [Flower](#mobile-flower) contracts.

## Mobile Shell
### Persistent navigation and tools
The existing ordered page tabs remain horizontally scrollable.

Download counts and failure attention derive from the same download manager used on desktop. A newer panel request cancels an outgoing handoff.

### Panel boundary and dismissal
One transient requested state selects closed, plugins, More, or a tools subpage.

No drag, snap, or persisted geometry is owned by the product.

## Mobile Flower
The bottom Flower tab enters Flower and opens its conversation drawer.

Background summaries cannot open or close the drawer.

A later focus choice, especially returning to the composer, wins; restoration must not reclaim focus, scroll the page, or interrupt the keyboard session.

# Boundaries

### Flower welcome
Desktop Flower retains its mark, title, introduction, working directory, four complete starter suggestions, and keyboard hints even when the chat region is 767 CSS pixels or narrower. Container queries adjust spacing and the suggestion grid; they cannot hide content or switch interaction mode.

Narrow layouts may ellipsize selection titles; explanations remain normal prose and mobile suggestion cards retain their compact presentation.

The shared local dialog has no global aria-modal claim. Initial focus goes to a close button, never search.

Desktop transitions close mobile navigation and restore the framework toolbar without recreating the active business page.

The [Activity companion](flower-activity-companion.md#companion) owns product placement. The shared [floating boundary](env-app-floating-layer-order.md) owns visible viewport geometry and safe areas.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/App.tsx` - Source.
- `redeven:internal/envapp/ui_src/scripts/checkHeaderIsland.mjs` - Production header layout and interaction.
- `redeven:internal/envapp/ui_src/src/ui/widgets/FileBrowserWorkspace.navigation.browser.test.tsx` - Tests.
