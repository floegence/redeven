---
type: UI Contract
title: Redi message appearance
tags: [flower, themes, accessibility, selection]
lifecycle: contract
reviewed_at: "2026-12-17"
---
# Summary

Shared Redi uses Floe colors for compact reading and continuous native selection. Answered receipts show all questions and answers in canonical pairs without disclosure or choices. Use regular questions, medium answers and a quiet check by localized status.

# Contract

## Conversation layout

Use [FlowerConversationLayout](../../internal/flower_ui/src/FlowerConversationLayout.tsx) for App Studio, projects, automation and canvas conversations. Keep one editor and transcript through placement changes. Place workflow changes and delivery review above the entire composer dock. A reader without an editor, such as run inspection, explicitly places progress with the transcript.

Align text, progress and editor to one column, accounting for each scroll gutter. Keep 0.35rem between single-line progress and the editor without a queue. In embedded conversations keep progress above the shrinking editor throughout the return from a question or approval. Reserve the lane in established conversations, not starters or very short panels. Size compact panels by their own bounds. Preserve collapsed companion controls and scrollable approval and reply actions.

## Transcript reading scale
Show admitted user text literally across live, queued and ranged history, preserving numbering, indentation, tabs and blank lines. Preview Markdown from the toolbar. Formatted lists use native markers.

Use `0.875rem` and unitless `1.75` line height for both speakers. Preserve published composer control scale.

## Message reading roles
Use 500 for plain text, Markdown paragraphs and lists including previews and streams, 600 for headings and strong emphasis. Preserve quote, table, code and tool roles. Use chat foreground for assistant body and headings. Never rewrite Markdown or infer metadata from bold, dates, IDs or [citations](flower-citations.md), which own links and copy.

## Filled messages and content

Sent text and answered receipts use `floe-well-on-plane`, 4% foreground mix, grouped corners and 16px horizontal padding. Require ≥7:1 ink at least as strong as assistant ink. Reserve secondary color for status/redaction. Divide responses quietly. Right-align text, placeholders and actions. Fit short text, capping at 78% of desktop transcript or full narrow column.

Root and side user rows directly expose time, Copy original, Markdown toggle and eligible edit/version actions at right. Copy full authored text via scoped reads even when paged. Format complete text only. Pending sends grant no edits.

User messages, queue, final answers and SubAgent events show local `HH:mm`. At midnight prefix older dates with `MM-DD` (`YY-MM-DD` across years). Hover reveals full local time. Preserve instant in `datetime`. Omit invalid/missing times.

Fine pointers reveal user and final actions/times on message or toolbar hover or visible keyboard focus. Preserve hit area, tab order and layout. Always show touch controls, delivery and recovery. Respect reduced motion.

## Completed assistant answers

In main, private and SubAgent readers, reserve the action row's size and gap under the last live assistant text, excluding thinking. Use the same dimensions for the final controls, including touch targets. Keep actions unavailable until the final boundary is confirmed. When following a completed reply with unchanged text, keep the last line within 1 CSS px across publication.

In root/private transcripts place actions under the last confirmed final text. Copy Markdown, View original and HTML export include all final segments in order. Copy preserves whitespace and fences, joining with blank lines. Original opens selectable plain text over the reply. Escape refocuses trigger. Scope deferred bodies and export citations to displayed conversation. Show turn end at right, falling back to message time. Require Fork authorization. Private sides cannot source ordinary forks.

## Queued input beside the composer

Use neutral borderless 32px rows with 2px gaps and 4px composer inset. Scroll at min(10rem, 30vh). Show full tooltip on truncation. Preserve drag/edit/send-now/delete and preview permissions. Reserve ≥24px actions on hover/focus or always on touch. Keep neighbors stable during pending/stream updates.

## User media and resources
Order image thumbnails, wrapping resources, nonempty text bubble, then timestamp/copy. Scope canonical previews by thread/turn/reference. Queued actions keep separate authority and click guard.

## Native text selection
Share one theme selection pair across prose, code, tables, receipts and queued bubbles per surface. Island uses dark palette. Omit inline code horizontal padding. Require ≥4.5:1 text/highlight and ≥1.5:1 highlight/surface across presets and materials.

Skip actions, timestamps and turn summaries in native ranges, preserving authored time-like text. Keyboard/menu copy respects bidirectional partial selections. Receipt copy includes complete ordered pairs and localized hidden-answer placeholder. Preserve stable [highlighting](flower-code-highlighting.md).

# Boundaries

Forced colors use `Highlight` / `HighlightText` for sent bubbles, native reading surfaces for pending input/insets and contrasting system selection roles. See [Desktop palette](../desktop/desktop-shell-theme-state.md) and [material](surface-material.md).

# Evidence

- [Progress, resizing and retained drafts](../../internal/envapp/ui_src/src/ui/FlowerSurface.sendFeedback.browser.test.tsx)
- [Answer actions, focus and fidelity](../../internal/envapp/ui_src/src/ui/FlowerSurface.answerActions.browser.test.tsx)
- [Queue layout, themes, keys and scrolling](../../internal/envapp/ui_src/src/ui/FlowerSurface.queueLayout.browser.test.tsx)
- [Contrast, selection and forced colors](../../internal/envapp/ui_src/src/styles/flowerMessageContrast.browser.test.tsx)
- [Cross-message selection and copy](../../internal/envapp/ui_src/src/ui/FlowerSurface.messageCopy.browser.test.tsx)
