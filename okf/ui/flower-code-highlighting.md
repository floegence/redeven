---
type: UI Contract
title: Redi code highlighting
tags: [flower, markdown, syntax, performance]
lifecycle: contract
reviewed_at: "2026-12-09"
---
# Summary

Redi retains committed Markdown. Floe enhanceCodeBlock colors visible completed labelled fences across Env App and Desktop, preserving geometry, focus, selection and copy with plain fallback. Main/private chats toggle closed SVG and HTML preview/source without wider media access.

# Contract

## Stable content boundary

Decorate incremental changes only. Preserve settled blocks, copy icons, selection and HTML media. Never repeat Worker jobs. Qualify frozen releases. Timings apply only to fixtures.

```bash
bash scripts/check_desktop_electron_test_runtime.sh desktop
node scripts/check_flower_code_highlighting.mjs --output=/tmp/flower-code-highlighting
```

# Boundaries

## Interaction and cost
One lazy Floe Worker schedules visible blocks. Preserve full text, endings and copy at limits. Never inject grammar HTML.

# Evidence

- [Region lifetime and released enhancement](../../internal/flower_ui/src/chat/markdown/FlowerMarkdownBlock.tsx)

- [Browser interaction acceptance](../../internal/envapp/ui_src/src/ui/FlowerMarkdown.highlight.browser.test.tsx)
