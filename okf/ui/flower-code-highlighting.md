---
type: UI Contract
title: Flower code highlighting
tags: [flower, markdown, syntax, performance]
lifecycle: contract
reviewed_at: "2026-12-09"
---
# Summary

Flower retains committed Markdown. Floe enhanceCodeBlock colors visible completed labelled fences across Env App and Desktop, preserving geometry, focus, selection and copy with plain fallback. Main/private chats toggle closed SVG and HTML preview/source without wider media access.

# Contract

## Stable content boundary

Decorate incremental-parser changes only. Finalize pending work without releasing settled blocks, recreating copy icons, resubmitting Worker jobs or replacing selection. Preserve HTML media semantics. Qualify with frozen published dependencies. Fixture timing covers tested inputs only.

```bash
bash scripts/check_desktop_electron_test_runtime.sh desktop
node scripts/check_flower_code_highlighting.mjs --output=/tmp/flower-code-highlighting
```

# Boundaries

## Interaction and cost
One lazy Floe Worker schedules visible blocks only. Preserve full text, line endings and copy under decoration limits. Never inject grammar output as HTML.

# Evidence

- [Region lifetime and released enhancement](../../internal/flower_ui/src/chat/markdown/FlowerMarkdownBlock.tsx)

- [Browser interaction acceptance](../../internal/envapp/ui_src/src/ui/FlowerMarkdown.highlight.browser.test.tsx)
