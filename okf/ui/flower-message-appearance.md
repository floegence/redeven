---
type: UI Contract
title: Redi message appearance
tags: [flower, themes, accessibility, selection]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Shared Redi uses Floe colors for compact reading and continuous native selection. Answered receipts show all questions and answers in canonical pairs without disclosure or choices. Use regular questions, medium answers and a quiet check by localized status.

# Contract

## Conversation layout

[FlowerConversationLayout](../../internal/flower_ui/src/FlowerConversationLayout.tsx) retains one editor and transcript across App Studio, project, automation and canvas placements. Keep workflow changes and delivery review above the dock. Editorless readers place progress in the transcript.

Align text, progress and editor across gutters. Without queue, leave 0.35rem under single-line progress. Keep embedded progress above shrinking editors after decisions. Reserve this lane except on starters and short panels. Size compact panels locally. Preserve collapsed controls and scrollable actions.

## Transcript reading scale
Show user text literally in live, queued and ranged history, preserving numbering, indentation, tabs and blank lines. Toolbar Markdown previews use native list markers.

Both speakers use `0.875rem` at unitless `1.75` line height. Keep published composer scale.

## Message reading roles
Use weight 500 for text, Markdown paragraphs and lists even in previews/streams, 600 for headings and strong emphasis. Preserve quote/table/code/tool roles and chat foreground for assistant prose and headings. Never rewrite Markdown or infer metadata from bold, dates, IDs or [citations](flower-citations.md), which own links and copy.

## Filled messages and content

Use `floe-well-on-plane`, 4% foreground mix, grouped corners and 16px side padding for sent text and receipts. Match or exceed assistant ink at ≥7:1. Limit secondary color to status/redaction. Divide responses quietly. Right-align text, placeholders and actions. Fit content up to 78% desktop width or full narrow column.

Root and side rows expose time, Copy original, Markdown and eligible edit/version actions at right. Copy complete originals via scoped reads across pages. Format complete text only. Pending sends cannot edit.

User, queue, final and SubAgent rows show valid local `HH:mm`. At midnight prefix older dates with `MM-DD` (`YY-MM-DD` across years). Show full time on hover and instant in `datetime`.

Reveal user/final actions and times on fine-pointer message/toolbar hover or visible keyboard focus. Preserve targets, tab order and layout. Always show touch controls, delivery and recovery. Respect reduced motion.

## Completed assistant answers

Main, private and SubAgent readers reserve one action row and gap under the current reply, sized for the pointer. The last assistant text keeps this space through publication inside a process, even after tools or user input. Disclosure and completion notifications do not change ownership. Release it when later work takes the tail or the turn settles in the document. Only confirmed final text gets controls.

While following unchanged prose, keep the last line and preceding visible message within 1 CSS px across publication, ordinary clicks and popup dismissal without relying on scroll compensation.

Place root/private actions under last confirmed final text. Copy Markdown, View original and HTML export preserve final segment order. Copy joins with blank lines, retaining whitespace and fences. Overlay selectable original text. Escape refocuses trigger. Scope deferred bodies and citations to displayed conversation. Show end time at right or message time. Require Fork authorization. Exclude private sides from ordinary forks.

## Queued input beside the composer

Neutral borderless 32px rows have 2px gaps, 4px composer inset and scroll at min(10rem, 30vh). Tooltip reveals truncation. Preserve drag/edit/send-now/delete and preview rights. Reserve ≥24px actions on hover/focus or always on touch. Hold neighbors stable through updates.

## User media and resources
Order thumbnails, wrapping resources, nonempty bubble, timestamp/copy. Scope previews by thread/turn/reference. Queue retains separate authority and click guard.

## Native text selection
Share a selection pair per surface across prose, code, tables, receipts and queue. Island uses dark palette. Omit horizontal inline code padding. Across presets/materials require ≥4.5:1 text/highlight and ≥1.5:1 highlight/surface.

Exclude controls, times and turn summaries from native ranges, retaining authored times. Keyboard/menu copy honors partial and backward selections. Receipt copy includes ordered pairs and localized hidden-answer placeholder. Preserve [highlighting](flower-code-highlighting.md).

# Boundaries

Forced colors use `Highlight` / `HighlightText` for sent bubbles, native reading surfaces for pending input/insets and contrasting system selection roles. See [Desktop palette](../desktop/desktop-shell-theme-state.md) and [material](surface-material.md).

# Evidence

- [Progress, resizing and retained drafts](../../internal/envapp/ui_src/src/ui/FlowerSurface.sendFeedback.browser.test.tsx)
- [Answer actions, focus and fidelity](../../internal/envapp/ui_src/src/ui/FlowerSurface.answerActions.browser.test.tsx)
- [Frame-by-frame reply continuity](../../internal/envapp/ui_src/src/ui/FlowerSurface.replyContinuity.browser.test.tsx)
- [Queue layout, themes, keys and scrolling](../../internal/envapp/ui_src/src/ui/FlowerSurface.queueLayout.browser.test.tsx)
- [Contrast, selection and forced colors](../../internal/envapp/ui_src/src/styles/flowerMessageContrast.browser.test.tsx)
- [Cross-message selection and copy](../../internal/envapp/ui_src/src/ui/FlowerSurface.messageCopy.browser.test.tsx)
