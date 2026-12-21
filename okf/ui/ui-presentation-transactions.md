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
Use `commitNow()` or equivalent synchronously on initialization, restore, permission correction, auto-open and recovery. Retain blockers.

## Activity and retained content
Activate Activity after shell feedback paints. Retain hidden Files grid measurements, width, range and scroll. Keep Redi transcript until latest cold selection is ready.

Lazy-mount pinned Apps in retained Floe panels. Follow foreground commits immediately. Hide paint, input and accessibility while preserving layout/iframe. Block input under Settings, management or recovery. Host owns admission/revocation/retirement. Mount hidden file listings outside layout.

## Measurement
Group Debug Console events by surface/source. Keep input tasks/frame gaps <50 ms. Flag intent at 32 ms and content at 100 ms. Check distributions and long-task limits.

# Boundaries

Keep one canonical business state.

Retire owners on Environment/permission-root replacement, recovery, resource pressure policy or explicit close only.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/EnvAppShell.tsx:2405` - Source.
