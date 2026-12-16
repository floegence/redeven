---
type: UI Contract
title: Flower Activity companion and contextual Ask Flower placement
tags: [ui, flower, activity, companion, read-state, floret]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Flower stays live in its authorized Activity or Workbench host while a desktop island conversation is open. Each independent file preview owns one local companion after first use. Selection/paste/drop immediately edits the same intent; model discovery starts after paint without delaying caret focus. Only actual intent notes guide; no generated question/reply hint/placeholder.

# Contract

## Companion
### Companion ownership

Floe anchors island in shell overlay, not body. Activity/Workbench disclose down from top bar on plugin, Automation and Tessiven pages including independent canvases. Standalone file preview opens up. No layout shift; work cannot block collapse or destination input.

While another desktop Activity page is selected and the island is collapsed, keep the main transcript in its retained full-page host. Keep it inert, hidden from accessibility and disengaged from reading. Preserve scroll, draft and selection. Opening island chat from that page transfers the same editor to the companion.

### Desktop header island

Use a 24px anchor with an optional single-line dismissible actionable notice. Disclosure reaches edge; titlebar margins still dismiss/activate controls. Collapse restores dragging. Keep island/content/waiting indicators dark in both themes. Back restores list/filter/scroll/focus; Collapse dismisses. Size fresh draft to editor, wrap files/refs with independent preview/retry/remove. Gate actions by capability; skip reveal for reduced motion.

Valid [CPU/network samples](../architecture/runtime-system-monitoring.md#sampling-and-presentation) can precede [viewer baseline](flower-live-timeline.md#baseline-and-windows). Verified island rows contain root conversations only: each root counts once; child SubAgent threads stay in their parent status card and never create separate counts, preview/list rows or notices. Running maps to In progress, reply/approval to Needs input, remaining activity newer than receipt to Unread. Queue alone isn't running. Align filters; dot only on Unread. With neither counts nor sample show actionable glyph. Same-owner reconnect retains verified rows, baseline announces no transitions; owner/access loss clears.

Notice ends with status; next run retracts old outcome. Hover/click/Down previews reply/approval, then running in list order, otherwise unread or View all. Show four rows plus partial fifth, all reachable. Full list starts at top; brief pointer exit keeps preview. Sort by canonical activity revision/ID, not pin/read changes. Search via button/command binding. No terminal-footer/mobile header entry.

### Stable Flower placement

Retain underlying Flower theme/transcript/position/editor. Island owns separate live selection/window on first use, retained across Back/Collapse without resubscribing. With no Flower page use retained main editor. Only main publishes overview activity/restores persisted sends. Island has no subagent/browser/Desktop management or viewer restore tab. Status uses shape and color. Align hidden/inert/ARIA. Workbench deselection changes focus, not placement. [Settings](flower-setup-and-settings.md#retained-panels) owns forms.

### Contextual Ask Flower

Island Ask, shortcut and page menu target foreground Studio composer, Tessiven canvas or Automation designer. Libraries open unsent starter. Loading/unavailable/read-only never falls through. Center, creation history and installed plugins use global Ask. List rows/Continue address exact global threads without replacing drafts. Opening does not submit.

New companions may capture Activity read-only. [Launcher](flower-turn-launcher.md#submission) owns Send. Suppress floating Activity companion only. Keep underlying transcript/editor on failure/dismissal; hand off once to captured host on success. Narrow file preview never activates parent.

### Presence and summary
[Presence](flower-companion-presence.md#presence) owns collapsed priority, tails, completion, composer precedence and observation.

### Dismissal, focus, and reads
Shell, anchor and classified portals count inside. Trusted cross-origin bridge input preserves destination actions. SSE summaries carry activity only; baseline/read envelopes keep UserPublicID. Direct preview resize retains companion; unrelated windows dismiss.

## Contextual window
### Shared input card

Published PromptCard fits viewport up to 384px. Size to actual notes, bounded refs/editor and errors. One plane, distinct contrast boundary, opaque inset reference wells. File/model picks restore insertion. Group by provider, full model ID and availability, not reasoning labels. Stage once. Uncertain Send retains exact model, file IDs and request for explicit retry.

### Host boundary and motion

Capture File/Git menu or preview control point before focus moves; only source-less opens center high. Measure client coordinates including safe header/keyboard/zoom. Floe clamps/flips. `createFloatingPresence`: 280ms in/140ms out, 12/6px lift. Input immediate; exit revokes input but retains anchor/draft through reversal/unmount. Respect reduced motion.

### Interaction continuity
Autofocus unless disabled. Escape/Close restores origin; outside dismissal preserves destination input. IME/nested previews own Escape; related previews/direct geometry controls count inside. Paint busy, block duplicate sends/dismissal and make refs inert before admission. Shared launcher owns retry/uncertainty, removal, i18n and footer.

# Boundaries

Redeven owns content/request identity; Floe geometry, focus and presence. Placement, notice and hover cannot start a second stream/list read, take focus or open a conversation. Related portals share viewport; main Flower and other windows are independent.

# Evidence

EnvAppShell.flowerCompanion.browser.test.tsx covers real opening/dismissal/failure/handoff at desktop/mobile. Built check-ask-flower-previews.mjs qualifies source visibility, canonical/provider references, execution, answers and drafts. FlowerTurnLauncherWindow.bounds.browser.test.tsx covers bounds/continuity; check-flower-ask-card.mjs covers real Desktop entries/locales/themes/widths.
