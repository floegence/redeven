---
type: UI Contract
title: Input focus boundaries
tags: [ui, desktop, flower, accessibility, focus]
lifecycle: contract
reviewed_at: "2026-11-25"
---
# Summary

Published Floe owns focus presentation; Redeven supplies layout, semantic state and explicit compound-input boundaries. Buttons, links, checkboxes, and switches retain their distinct keyboard focus indicators; buttons inside an input boundary follow the upstream compound-control treatment.

# Contract

## One visible boundary
Use Floe defaults on inputs, textareas and native selects. Focus preserves border width, padding and size.

In Docs, the editable body fills the writing column below the toolbar. Clicking below the last paragraph places the caret. After entering a restored document, keep it visible when narrowing the window until the user returns to the library. Never frame the writing area on focus. Preserve keyboard indicators for toolbar buttons, links and embedded controls.

Underline the transparent Redi permission trigger label on keyboard focus.

Keep Redi transcript keyboard scrolling and context menu. Omit the viewport’s outer outline/shadow so clipping cannot leave a line above the composer. Preserve all descendant indicators.

## Published ownership
Desktop Welcome, Env App and Redi share released Floe. The dedicated chat composer uses its compound boundary. Only the native caret marks editor focus. Keep frame stable across input methods, toolbar indicators independent and system boundary visible in forced colors even unfocused. Preserve companion, embedded, approval and input-request treatments.

# Boundaries

Third-party frames, separate views and editor input carriers keep their published boundaries. Preserve IPC, persistence, authentication and navigation authority.

# Evidence

- `redeven:internal/envapp/ui_src/package.json` - Source.
- `redeven:internal/envapp/ui_src/src/styles/inputFocusVisual.browser.test.tsx` - Tests.
- `redeven:internal/envapp/ui_src/scripts/checkDocs.mjs` - Writing focus, keyboard traversal and blank page clicks.
