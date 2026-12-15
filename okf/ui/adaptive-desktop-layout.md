---
type: UI Contract
title: Adaptive desktop and mobile navigation
tags: [ui, desktop, layout, navigation, accessibility]
lifecycle: contract
reviewed_at: "2026-12-14"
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

The parent’s [conversation status card](flower-thread-sidebar.md#conversation-header) opens the private side pane. A confirmed empty list opens directly into a draft when creation is allowed. In a populated list the trailing plus opens a draft. Opening a row enters that child. Deletion confirms the selected title. Back returns to the list. The first draft in an empty pane needs only Close. Each parent starts with its pane closed, regardless of child count. Returning to a parent restores its open list, child or draft. The trailing close button closes the pane for that parent alone. Starting a new conversation focuses the main composer and keeps the pane closed through the first reply. Changing workspace clears private navigation state.

Only explicit open and close actions animate the pane. While selection is pending, the outgoing pane stays in place and becomes inert. Switching parents restores the destination layout immediately, including list rows and the first-message composer. Private reads use the selected parent and child together and end when leaving that destination. Starting a new conversation preserves the previous parent’s private draft.

The side header divider aligns with the parent’s. Wide panes slide at a fixed width. The parent takes its final width once at the start of each toggle, so the transcript, composer and status dock stay aligned throughout the slide. The closing pane overlays that layout until it leaves. The leading separator supports dragging and arrow keys, with a local width preference independent of the conversation directory. Available space limits the displayed width. Narrow panes occupy the full region and preserve the wide preference. Reduced motion makes both opening and closing immediate.

The private transcript uses the same [public transcript projection](flower-live-timeline.md#bodies-and-transport), tool groups and tool rows as the main conversation. Opening a tool reads its versioned details in the selected child. The indicator above the private composer shows delivery immediately, then synchronization while the admitted child opens. Observed run progress takes precedence. Its spacing from the private composer matches the main status row and composer. Both composers share the textarea and primary action controls. During a run, Stop occupies the empty composer and sits beside Send when the user adds content. An empty composer offers Resume for a resumable execution. Resume requires explicit button activation. Enter in the editor submits or stops according to the displayed state.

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

- `redeven:internal/envapp/ui_src/src/ui/FlowerSideConversations.passages.browser.test.tsx` - Parent switching, pane motion, focus and first send from a new conversation.
- `redeven:internal/envapp/ui_src/src/ui/App.tsx` - Source.
- `redeven:internal/envapp/ui_src/scripts/checkHeaderIsland.mjs` - Production header layout and interaction.
- `redeven:internal/envapp/ui_src/src/ui/widgets/FileBrowserWorkspace.navigation.browser.test.tsx` - Tests.
