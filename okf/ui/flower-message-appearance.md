---
type: UI Contract
title: Flower message appearance
tags: [flower, themes, accessibility, selection]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Shared Flower uses Floe colors for compact reading and continuous native selection across messages. Answered receipts retain every complete question followed by its answer in canonical order, without disclosure or choices. Questions use regular weight, answers medium weight, and a quiet check accompanies the localized status.

# Contract

## Transcript reading scale
User bubbles display admitted text literally, including numbering, indentation, tabs and blank lines. The message toolbar offers a Markdown preview. Whole-message copy reads the complete authored text. Queued and ranged history use the same literal reading style. Formatted lists use native markers. Existing records retain the text their writer admitted.

Assistant/user text uses `0.875rem` and unitless `1.75` line height. Composer controls retain published control scale.

## Message reading roles
User text and assistant replies share weight 500 for plain text, Markdown paragraphs and lists, including user Markdown previews and streaming replies. Headings and strong emphasis use 600. Quotes, tables, code and tool activity keep their own reading roles. Assistant body and headings use the chat foreground. Presentation does not rewrite Markdown or infer metadata from authored bold text, dates, identifiers or citations. [Citations](flower-citations.md) own destinations/copy.

## Filled messages and content

Sent text and answered receipts use `floe-well-on-plane` with 4% foreground mix, group corners and 16px horizontal padding. Body ink ≥7:1 and at least as strong as assistant ink on the same surface. Only status/redaction is secondary. Separate responses with quiet dividers. Align text/placeholders/actions at right. Fit short text intrinsically; cap at 78% of full transcript on desktop, full column on narrow.

Root and side conversations place the user message time, Copy original, Markdown preview/original toggle and available edit/version actions in a single right-aligned row, without a More menu. Copy always reads authored text, including the complete scoped body for paged history. Format only complete text. Pending sends cannot authorize history edits.

User messages, queued turns, final answers and SubAgent events show local 24-hour time (`HH:mm`). At local midnight, earlier messages gain `MM-DD` or `YY-MM-DD` for other years. Hover reveals the full local timestamp. Keep the original instant in `datetime` and omit missing or invalid times.

On hover-capable fine pointers, reveal user and final-answer actions and their timestamps while hovering the message or its toolbar, or when a control has visible keyboard focus. Preserve the toolbar hit area, tab order and layout at rest. Touch controls, delivery status and recovery stay visible. Respect reduced motion.

## Completed assistant answers

Root and private transcripts show one action row under the last text segment of a confirmed final answer. Copy, View original and HTML export use all final segments in order. View original opens a selectable plain-text dialog over the formatted reply. Copy Markdown preserves authored whitespace and fences, joining final segments with a blank line. Escape returns focus to the trigger. Deferred bodies and export citations are read through the displayed conversation. The time on the right is the turn end, falling back to the message time if unavailable. Show Fork only when authorized: a private side conversation is not a source for an ordinary fork.

## Queued input beside the composer

Shared Flower renders a neutral borderless list: 32px rows, 2px gaps, 4px composer inset, scroll at min(10rem, 30vh). Truncate visually with full tooltip. Drag/edit/send-now/delete and previews retain existing authority. Reserve ≥24px actions, reveal on hover/focus, visible on touch; pending/stream updates never shift neighbors.

## User media and resources
Order is image thumbnails, wrapping resource cards, text bubble, then timestamp/copy. Resource/image-only messages omit empty bubbles. Canonical previews use exact thread/turn/reference identity; queued actions retain their separate authority/click guard.

## Native text selection
Within each conversation surface, assistant and user text, code, tables, receipts and queued bubbles share one theme-derived selection pair. The island uses its own dark palette. Inline code has no horizontal padding that could interrupt a native range. Across presets and materials require at least 4.5:1 for selected text against its highlight and 1.5:1 for the highlight against the reading surface.

Native ranges skip action rows, timestamps and turn summaries, not time-like text in the message. Keyboard and context-menu copy respect partial selections in either direction. Copying answered receipts retains complete ordered questions/answers and the localized hidden-answer placeholder. [Highlighting](flower-code-highlighting.md) retains its own stable-content contract.

# Boundaries

Forced colors map sent bubbles to `Highlight` / `HighlightText`, pending input and insets to native reading surfaces, and selection to contrasting system roles. Palette and material ownership remain with [Desktop shell theme state](../desktop/desktop-shell-theme-state.md) and [shared surface material](surface-material.md).

# Evidence

- [Answer actions, keyboard focus and Markdown fidelity](../../internal/envapp/ui_src/src/ui/FlowerSurface.answerActions.browser.test.tsx)

- [Compact queue geometry, themes, keyboard access and short-window scrolling](../../internal/envapp/ui_src/src/ui/FlowerSurface.queueLayout.browser.test.tsx)

- [Theme/material contrast, native selection and forced colors](../../internal/envapp/ui_src/src/styles/flowerMessageContrast.browser.test.tsx)
- [Cross-message selection geometry, keyboard and context-menu copy](../../internal/envapp/ui_src/src/ui/FlowerSurface.messageCopy.browser.test.tsx)
