---
type: UI Contract
title: UI presentation transactions
tags: [ui, interaction, performance, keep-alive]
lifecycle: contract
reviewed_at: "2026-11-20"
---
# Summary

Navigation selects synchronously, paints intent, commits target visibility, then focuses/resizes/scrolls/measures after content paint. Floe owns visual/committed value separation; Redeven applies it across heavy product surfaces without duplicating business state.

# Contract

## Mechanism
Commit synchronously via `commitNow()` or equivalent on initialization, restore, permission correction, automatic open and recovery. Preserve blocking presentations.

## Activity and retained content
Activity uses Shell UI-first activation after paint. Retain hidden Files grid measurements, width, range and scroll. Keep current Flower transcript until latest cold selection is ready.

Mount pinned Apps lazily in Floe retained Activity panels. Follow foreground commit immediately. Hide paint, input and accessibility while preserving layout and iframe. Disable interaction under Settings, management or blocking recovery. Host owns admission, revocation and retirement. Keep hidden file listings mounted outside layout.

## Measurement
Group Debug Console events by surface/source. Keep renderer tasks/frame gaps <50 ms during input. Flag intent at 32 ms and content at 100 ms. Browser/performance checks enforce distributions and long-task limits.

# Boundaries

Keep business state canonical.

Environment or permission-root replacement, recovery, resource pressure policy and explicit closure may retire owners. Navigation alone retains them.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/EnvAppShell.tsx:2405` - Source.
