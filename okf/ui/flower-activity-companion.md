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

Floe anchors the island in the shell overlay, not body. Activity and Workbench use the same downward top-bar disclosure on plugin, Automation and Tessiven pages, including independent canvas windows. Standalone file preview opens upward. No layout shift; running work cannot prevent collapse or destination input.

### Desktop header island

The compact 26px anchor can show an actionable, dismissible single-line notice without changing geometry. Disclosure reaches the window edge; titlebar margins still dismiss or activate their controls. Collapse restores native dragging. The island keeps its dark material in either workspace theme, including conversation content and waiting indicators. Back restores list, filter, scroll and focus; Collapse dismisses. Fresh draft fits the editor. Files/refs wrap together with independent preview/retry/remove. Actions reflect current capabilities; reduced motion skips reveal.

Show valid [CPU/network readings](../architecture/runtime-system-monitoring.md#sampling-and-presentation) even before [viewer baseline](flower-live-timeline.md#baseline-and-windows). Verified conversation counts take priority. Each thread counts once: In progress for running, Needs input for reply/approval, Unread for remaining threads with activity newer than their shared receipt. Queue alone is not running. Filters agree; only Unread rows show a dot. With neither counts nor sample, show actionable glyph. On same-owner reconnect retain last verified rows; baseline announces no transitions. Owner/access loss clears projection.

Live notice lasts only while status holds; next run retracts previous outcome. Hover/click/Down previews reply/approval first, then running in list order, otherwise unread results or View all. Show four full rows and a partial fifth with all rows reachable. Full list opens at top; brief pointer exit preserves preview. Sort by canonical activity revision and thread ID, not pin/read changes. Search uses button/command binding. No terminal-footer or mobile header entry.

### Stable Flower placement

Keep the displayed Flower page/widget mounted with its theme, transcript, reading position and editor. Island owns a separate live selection/window on first use; Back/Collapse retain it without another subscription. If no underlying Flower page, use retained main editor. Only main publishes overview activity and restores persisted sends. No subagent/browser/Desktop management or viewer restore tab in island. Status uses shape and color. Keep hidden/inert/ARIA states aligned. Workbench deselection changes focus, not available placement. [Settings](flower-setup-and-settings.md#retained-panels) owns forms.

### Contextual Ask Flower

Island Ask, shell shortcut and page menu address the foreground Studio composer, Tessiven canvas or Automation designer. Libraries open their unsent starter. Loading/unavailable/read-only never falls through. Center, creation history and installed plugins use global Ask. Explicit list rows/Continue still address exact global threads without overwriting drafts. Opening Ask does not submit.

New companions may capture Activity read-only; [launcher](flower-turn-launcher.md#submission) owns Send. Suppress only floating Activity companion. Keep underlying editor/transcript intact on failure/dismissal and hand off once on success to captured host. Narrow file previews keep their own conversation without activating parent.

### Presence and summary
[Presence](flower-companion-presence.md#presence) owns collapsed priority, tails, completion, composer precedence and observation.

### Dismissal, focus, and reads
Shell, anchor and classified Flower portals count inside. Trusted cross-origin bridge input participates without consuming destination actions. SSE summaries carry activity only; baseline/read envelopes retain UserPublicID. Direct preview resize retains companion; unrelated windows dismiss it.

## Contextual window
### Shared input card

Published PromptCard fits viewport up to 384px. Actual notes, bounded references/editor and errors determine height. Use one plane with distinct contrast boundary and opaque inset reference wells. File/model picks restore insertion. Group models by provider, full ID and availability; reasoning labels are not identities. Stage attachments once; uncertain send retains exact model, attachment IDs and request for explicit retry.

### Host boundary and motion

Anchor to the captured source point before focus moves (File/Git menu, preview control); only source-less opens center high. Measure layout in client coordinates including safe header/keyboard/zoom; Floe clamps/flips. `createFloatingPresence` owns 280ms entrance/140ms exit and 12/6px lift. Input works immediately on open; exit revokes input at once but retains anchor/draft through unmount or reversal. Respect reduced motion.

### Interaction continuity
Autofocus unless disabled. Escape/Close restores origin; outside dismissal preserves destination input. IME/nested previews retain Escape ownership; related previews/direct geometry controls count inside. Before admission, paint busy state, prevent duplicate sends/dismissal and make references inert. Shared launcher owns exact retry/uncertainty, removal, localization and footer rules.

# Boundaries

Redeven owns content and request identity; Floe owns geometry, focus and presence. Workbench placement, notice or hover cannot start another stream/list read, take focus or open a conversation. Related portals share the viewport; main Flower and other windows remain independent.

# Evidence

EnvAppShell.flowerCompanion.browser.test.tsx covers real opening/dismissal/failure/handoff at desktop/mobile. Built check-ask-flower-previews.mjs qualifies source visibility, canonical/provider references, execution, answers and drafts. FlowerTurnLauncherWindow.bounds.browser.test.tsx covers bounds/continuity; check-flower-ask-card.mjs covers real Desktop entries/locales/themes/widths.
