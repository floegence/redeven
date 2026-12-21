---
type: UI Contract
title: Redi Activity companion and contextual Ask Redi placement
tags: [ui, flower, activity, companion, read-state, floret]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Desktop island chat retains Redi in its authorized host. Each file preview keeps one companion after first use. Selection, paste and drop edit intent immediately. Discover models after paint without delaying focus. Show actual notes only, omitting generated prompts, hints and placeholders.

# Contract

## Companion
### Companion ownership

Anchor Floe’s overlay below Activity/Workbench bars including plugin, Automation and Tessiven canvases, or above standalone preview controls. Preserve layout, immediate collapse and destination input.

Under other Activity pages keep transcript inert, accessibility-hidden and disengaged from reads. Retain scroll, draft and selection. Move editor on open.

### Desktop header island

Use a 24px edge anchor with optional actionable, dismissible single-line notice. Preserve titlebar controls and dismissal. Collapse dismisses and restores drag. Back restores list/filter/scroll/focus. Keep island and waiting indicators dark. Fit drafts to editor. Wrap files/refs with preview/retry/remove. Respect capabilities and reduced motion.

[CPU/network samples](../architecture/runtime-system-monitoring.md#sampling-and-presentation) may precede [viewer baseline](flower-live-timeline.md#baseline-and-windows). Count each verified root once. Show children only in parent status. Filter by In progress (running, excluding queue alone), Needs input (reply/approval), then Unread (past receipt, dot only here). Without samples/counts show actionable glyph. Retain rows on same-owner reconnect, clear on owner/access loss.

End notices with status. Retract outcomes on next run. Hover/click/Down previews reply/approval then running in list order, else unread or View all. Show four rows plus a partial fifth. Keep all reachable. Tolerate brief exits. Start full list at top. Sort by activity revision/ID independent of pins/reads. Search by button or command. Omit terminal-footer/mobile header entries.

### Stable Redi placement

Retain theme, transcript, position and editor. Create live selection/window on demand. Back/Collapse keep subscriptions. Reuse main editor without Redi page. Only main publishes overview and restores sends. Exclude subagent/browser/Desktop management and viewer restore tab. Pair shape/color. Align hidden/inert/ARIA. Workbench deselection affects focus only. [Settings](flower-setup-and-settings.md#retained-panels) owns forms.

### Contextual Ask Redi

Route Ask, shortcuts and menus to foreground Studio composer, Tessiven canvas or Automation designer. Libraries open unsent starters. Never redirect loading, unavailable or read-only targets. Center, creation history and installed plugins use global Ask. Rows/Continue target exact threads without losing drafts.

Companions may capture read-only Activity, suppressing only its floating companion. [Launcher](flower-turn-launcher.md#submission) sends explicitly. Keep transcript/editor until one successful handoff. Narrow previews never activate parent.

### Presence and summary
[Presence](flower-companion-presence.md#presence) owns priority, tails, completion and observation.

### Dismissal, focus, and reads
Shell, anchor, owned portals and preview resize count inside. Other windows dismiss. Preserve trusted cross-origin actions, activity-only SSE summaries and UserPublicID in baseline/read envelopes.

## Contextual window
### Shared input card

Fit PromptCard to viewport (384px max), notes, bounded refs/editor and errors. Use one contrasting plane with opaque inset wells. Restore insertion after file/model picks. Group by provider, full model ID and availability, excluding reasoning. Stage once. Explicit retries reuse exact model and file IDs.

### Host boundary and motion

Capture File/Git menu or preview point before focus shifts. Center high only without source. Account for header, keyboard and zoom in client coordinates. Floe clamps/flips. `createFloatingPresence` enters/exits in 280/140ms with 12/6px lift. Allow input immediately until exit. Retain anchor/draft through reversal/unmount. Respect reduced motion.

### Interaction continuity
Autofocus unless disabled. Escape/Close restores origin. Outside dismissal keeps destination input. IME/nested previews own Escape. Related previews/geometry count inside. Block dismissal, duplicate send and refs while busy before admission. Launcher handles retry, uncertainty, removal, i18n and footer.

# Boundaries

Redeven owns content/requests. Floe owns geometry, focus and presence. Placement, notices and hover cannot duplicate streams/reads, steal focus or open chat. Only related portals share viewport.

# Evidence

EnvAppShell.flowerCompanion.browser.test.tsx covers entry, dismissal and handoff. Built check-ask-flower-previews.mjs checks sources, provider refs, execution, answers and drafts. FlowerTurnLauncherWindow.bounds.browser.test.tsx covers continuity. check-flower-ask-card.mjs checks Desktop, locales, themes and widths.
