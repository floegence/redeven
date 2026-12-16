---
type: UI Contract
title: Flower Activity companion and contextual Ask Flower placement
tags: [ui, flower, activity, companion, read-state, floret]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Desktop island chat retains Flower in its authorized host. Each file preview keeps one companion after first use. Selection, paste and drop edit intent immediately. Discover models after paint without delaying focus. Show actual notes only, omitting generated prompts, hints and placeholders.

# Contract

## Companion
### Companion ownership

Anchor in Floe shell overlay. Open down from Activity/Workbench bars, including plugin, Automation and Tessiven canvases, or up in standalone file previews. Preserve layout and immediate collapse/destination input.

Under another desktop Activity page keep the collapsed full transcript inert, accessibility-hidden and disengaged from reads. Preserve scroll, draft and selection. Move that editor on chat open.

### Desktop header island

Use a 24px anchor with optional actionable, dismissible single-line notice. Reach edge, preserving titlebar dismissal and controls. Collapse dismisses and restores dragging. Back restores list/filter/scroll/focus. Keep island and waiting indicators dark. Fit drafts to editor. Wrap files/refs with separate preview/retry/remove. Respect capabilities and reduced motion.

[CPU/network samples](../architecture/runtime-system-monitoring.md#sampling-and-presentation) may precede [viewer baseline](flower-live-timeline.md#baseline-and-windows). Count each verified root once. Show children only in parent status. Align filters to In progress (running, excluding queue alone), Needs input (reply/approval), then Unread (newer than receipt, dot here only). Without sample/counts show actionable glyph. Retain rows on same-owner reconnect, clearing on owner/access loss.

End notices with status. Next run retracts outcomes. Hover/click/Down previews reply/approval then running in list order, else unread or View all. Reveal four rows plus partial fifth, all reachable. Tolerate brief pointer exits. Start full list at top. Sort by canonical activity revision/ID independently of pins/reads. Search by button or command. Omit terminal-footer/mobile header entries.

### Stable Flower placement

Retain Flower theme/transcript/position/editor. Create live island selection/window on demand. Back/Collapse retain subscriptions. Without Flower page reuse main editor. Main alone publishes overview and restores persisted sends. Exclude subagent/browser/Desktop management and viewer restore tab. Pair shape/color. Align hidden/inert/ARIA. Workbench deselection affects focus only. [Settings](flower-setup-and-settings.md#retained-panels) owns forms.

### Contextual Ask Flower

Ask, shortcut and menu target foreground Studio composer, Tessiven canvas or Automation designer. Libraries open unsent starters. Never redirect loading, unavailable or read-only targets. Center, creation history and installed plugins use global Ask. Rows/Continue preserve drafts and address exact threads.

New companions may capture read-only Activity, suppressing only its floating companion. [Launcher](flower-turn-launcher.md#submission) sends explicitly. Retain transcript/editor until successful single handoff to captured host. Narrow previews never activate parent.

### Presence and summary
[Presence](flower-companion-presence.md#presence) owns collapsed priority, tails, completion, composer precedence and observation.

### Dismissal, focus, and reads
Inside includes Shell, anchor, owned portals and preview resize. Unrelated windows dismiss. Preserve trusted cross-origin actions. SSE summaries carry activity only. Baseline/read envelopes keep UserPublicID.

## Contextual window
### Shared input card

Fit PromptCard to viewport up to 384px, notes, bounded refs/editor and errors. Contrast one plane with opaque inset reference wells. File/model picks restore insertion. Group by provider, full model ID and availability, excluding reasoning. Stage once. Retry uncertain requests explicitly with exact model and file IDs.

### Host boundary and motion

Capture File/Git menu or preview point before focus shifts. Center high only without source. Include safe header/keyboard/zoom in client coordinates. Floe clamps/flips. `createFloatingPresence` uses 280/140ms entry/exit with 12/6px lift. Enable input immediately, revoke at exit. Keep anchor/draft through reversal/unmount. Respect reduced motion.

### Interaction continuity
Autofocus unless disabled. Escape/Close restores origin. Outside dismissal preserves destination input. IME/nested previews own Escape. Related previews/geometry controls count inside. Before admission paint busy, block dismissal/duplicate sends and disable refs. Launcher owns retry, uncertainty, removal, i18n and footer.

# Boundaries

Redeven owns content/request identity. Floe owns geometry, focus and presence. Placement, notices and hover cannot duplicate streams/reads, take focus or open chat. Only related portals share viewport.

# Evidence

EnvAppShell.flowerCompanion.browser.test.tsx exercises desktop/mobile open, dismissal, failure and handoff. Built check-ask-flower-previews.mjs checks visible sources, canonical/provider refs, execution, answers and drafts. FlowerTurnLauncherWindow.bounds.browser.test.tsx verifies continuity. check-flower-ask-card.mjs covers Desktop entries, locales, themes and widths.
