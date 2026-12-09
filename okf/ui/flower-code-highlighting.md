---
type: UI Contract
title: Flower code highlighting
tags: [flower, markdown, syntax, performance]
lifecycle: contract
reviewed_at: "2026-12-09"
---
# Summary

Flower owns committed Markdown lifetime; Floe enhanceCodeBlock owns visible tokenization/scheduling/color. Completed labelled fences receive colors in Env App/Desktop while source stays readable/copyable. Closed SVG fences and HTML fences offer preview/source toggles in the main and private conversations; this fence capability does not grant the wider media-reference preview path. Highlighting preserves geometry, focus and selection; unavailable or excessive work leaves plain code.

# Contract

## Stable content boundary

Decorate only incremental-parser changes. Finalization finishes unfinished decoration without releasing settled blocks, recreating copy icons, resubmitting Worker work or replacing selected text. HTML preview fences retain media semantics. Qualify with published, frozen host dependencies; fixture timing is not an unlimited-input guarantee.

```bash
bash scripts/check_desktop_electron_test_runtime.sh desktop
node scripts/check_flower_code_highlighting.mjs --output=/tmp/flower-code-highlighting
```

# Boundaries

## Interaction and cost
Floe parses in one lazy Worker and schedules only visible blocks. It preserves text and line endings and never inserts grammar output as HTML.

These limits affect decoration only; they never truncate output or disable copying.

# Evidence

- [Region lifetime and released enhancement](../../internal/flower_ui/src/chat/markdown/FlowerMarkdownBlock.tsx)

- [Browser interaction acceptance](../../internal/envapp/ui_src/src/ui/FlowerMarkdown.highlight.browser.test.tsx)
