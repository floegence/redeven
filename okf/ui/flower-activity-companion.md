---
type: UI Contract
title: Flower Activity companion and contextual Ask Flower placement
tags: [ui, flower, activity, companion, read-state, floret]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Flower stays live in its authorized Activity or Workbench host while a desktop island conversation is open. Each independent file preview owns one local companion after first use. Selection/paste/drop immediately edits the same intent; model discovery starts after paint without delaying caret focus. Only actual intent notes guide; no generated question/reply hint/placeholder.

# Contract

## Companion
### Companion ownership
Floe owns anchored geometry, viewport clamps and outer Escape/outside dismissal in the explicit shell overlay, never body. Desktop Activity and Workbench supply a central top-bar accessory; the island grows down without changing header or workspace height. The standalone file preview retains its upward bottom disclosure. Running work cannot prevent collapse or destination input.

The same desktop island remains available on plugin pages (including pinned-page restoration), Automation, and Tessiven, including its independent canvas window. Disclosure, notifications, and explicit conversation navigation do not change with the foreground page.

### Desktop header island
An automatic single-line notice uses the compact anchor's footprint without animating the overlay geometry. It remains actionable and dismissible; opening the preview, list or chat still expands the island.

The surface meets the window edge with two outward-curving shoulders. While disclosed, titlebar space outside the island receives ordinary pointer input, including in embedded Desktop windows: either margin dismisses it, and controls keep their normal action. Collapse restores native dragging outside the compact entry without replacing the editor or its draft.

The island keeps the same black surface in either workspace theme. Fields, decisions and actions resolve their materials inside that dark scope. Sent text, links, code, turn summaries and both ends of the waiting-text shimmer use island colors, independently of the underlying conversation. Back restores the list, filter, scroll position and focus; Collapse dismisses the island. A fresh draft fits its editor without a welcome panel. References and files share a wrapping row; upload feedback sizes to the full message. Previews, retry and removal remain separate controls. The toolbar reflects the retained conversation's available actions. Conversation overview, resume and compose have distinct silhouettes and accents; Back and Collapse stay neutral. Only the outline and reveal animate towards Floe's destination rectangle; reduced motion skips the reveal.

The 26px compact island keeps one centered footprint. It shows [CPU and network readings](../architecture/runtime-system-monitoring.md#sampling-and-presentation) as soon as a valid sample arrives, even while the [viewer baseline](flower-live-timeline.md#baseline-and-windows) is pending. Verified conversation counts take priority. Each thread contributes to at most one count. Running threads belong to In progress, and threads awaiting a reply or approval belong to Needs input. Of the remaining threads, those with a personal unread receipt belong to Unread. Queuing a turn alone does not start a run. The list filters use the same categories and only rows in Unread show an unread dot. With no counts the island keeps the readings, or an actionable conversation glyph until a sample arrives. Same-owner reconnection retains the last verified rows until replacement; a baseline never announces task transitions. Changing owner or losing Flower access discards the conversation projection.

A live transition can briefly show one actionable notification while its thread still has that status. Starting the next run retracts the previous outcome immediately. Hover, click or Arrow Down opens a live preview. Threads awaiting a reply or approval come first, then running threads, in list order within each group. When both groups are empty, the preview shows unread terminal results or a single View all conversations entry. Up to four rows fit in full; a partial fifth signals that the list scrolls. Every eligible row remains reachable while counts and actions stay fixed. The full list opens at the top. A brief pointer excursion keeps the preview open. Chat retains its editor. A small search button and the existing command binding replace the command field. The terminal footer contains no Flower entry. Mobile navigation and independent previews do not acquire a desktop header.

All conversations and each filtered list show the most recently active thread first, using Flower's canonical activity revision and thread ID to break ties. A new completion moves up even when already read. Marking a thread read or pinning it in the sidebar preserves its activity rank.

### Stable Flower placement
Every desktop header island, including Activity's Flower page and a selected Workbench Flower widget, has the same summary, notifications, pointer and keyboard disclosure. The overview and list leave the editor in place. When a Flower page or widget is already displayed it stays mounted, with its original theme, transcript, scroll position and editor. The island opens its own live conversation on first use; no copied DOM or screenshot stands in for the page. The two selections and observer reading windows are independent. Back and Collapse retain the island editor in that host without another subscription. Only the main surface publishes overview activity and restores persisted sends. Subagent management, browser and desktop management, and the viewer (including its restore tab) are not island tools. List rows share status, unread and navigation columns; status has both a distinct color and shape. Badge actions share optical bounds independently of hit area.

When there is no underlying Flower page, the island uses the retained main editor. Hidden/aria-hidden/inert change together. Available unfiltered Workbench placement survives deselection; selection owns focus/input only. [Settings](flower-setup-and-settings.md#retained-panels) owns retained forms.

### Contextual Ask Flower
Ask Flower in the island overview, the shell shortcut and the page menu uses the foreground project's embedded composer in plugin creation, the current canvas in Tessiven, and the workflow designer in Automation. Their libraries open the existing unsent starter; opening Ask never submits a turn. A loading, unavailable or read-only owner does not fall through to global chat. Plugin Center, creation history and installed plugins use global Ask. Explicit list rows and Continue conversation still address the global conversation they identify; opening a page composer never overwrites that draft.

Explicit new companions may capture Activity through a read-only reader; [launcher](flower-turn-launcher.md#submission) owns sending. Ask Flower suppresses only floating Activity companion. Full-page/mobile/Workbench preserve conversation/editor/transcript while the card owns focus. Dismissal/failed admission retains the source; success hands off once to the new task in captured host. File previews keep their own prompt/conversation even when narrow, without activating parent shells.

### Presence and summary
[Presence](flower-companion-presence.md#presence) owns collapsed priority, tails, completion, composer precedence and observation.

### Dismissal, focus, and reads
Shell, anchor and classified Flower portals count inside. Trusted cross-origin bridge input participates without consuming destination actions. SSE summaries carry activity only; baseline/read envelopes retain UserPublicID. Direct preview resize retains companion; unrelated windows dismiss it.

## Contextual window
### Shared input card
Both hosts use published PromptCard/shared launcher, not another conversation manager. Width<=384px fits viewport; actual notes, bounded references/editor and errors determine height. One opaque frameless plane contains references, editor and attachment/model/Send toolbar; no divider/wash/ordinary border, while contrast modes retain a boundary. Reference chips use opaque inset wells via data-floe-prompt-reference.

File/model selection restores insertion. Searchable grouped Select shows provider brand/full model/availability with stable request-local IDs, not reasoning shorthand. Stage attachments once; uncertain admission retains exact model, attachment IDs and request for explicit retry.

### Host boundary and motion
Measure visible Shell header/Desktop safe area in client coordinates. PromptCard anchors at the supplied point, flips/clamps through Floe observeViewport including keyboard/zoom. File/Git preserve menu points across preparation; previews use their control; other entries capture origin before focus moves. Only source-less openings use upper center. Measure layout, not animated bounds.

Published createFloatingPresence owns 280ms entrance/140ms exit, 12/6px lift and restrained scale. Clamp preserves direction; reduced motion settles immediately. Commit initial styles once, even in rAF; input works in opening task. Exit immediately revokes input while retaining intent/anchor/draft until unmount; reversal retains editor/request identity. No product motion recipe.

### Interaction continuity
Autofocus unless disabled. Escape/Close restores origin; outside dismissal preserves destination input. IME/nested previews retain Escape ownership; related previews/direct geometry controls count inside. Before admission, paint busy state, prevent duplicate sends/dismissal and make references inert. Shared launcher owns exact retry/uncertainty, removal, localization and footer rules.

# Boundaries

Workbench supplies placement only. An observed transition may briefly reveal a notice without taking focus or opening conversation details. Moving retained trees adds no list load/stream; deselection does not move back. Redeven owns content/actions/request identity; Floe owns input/focus/geometry/presence. Viewport portal scope includes related previews; host body controls constrained scrolling. Cards add no durable/window manager; main Flower/other windows remain independent.

# Evidence

EnvAppShell.flowerCompanion.browser.test.tsx covers real opening/dismissal/failure/handoff at desktop/mobile. Built check-ask-flower-previews.mjs qualifies source visibility, canonical/provider references, execution, answers and drafts. FlowerTurnLauncherWindow.bounds.browser.test.tsx covers bounds/continuity; check-flower-ask-card.mjs covers real Desktop entries/locales/themes/widths.
