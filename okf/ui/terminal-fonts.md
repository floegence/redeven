---
type: UI Contract
title: Terminal fonts across client devices
tags: [ui, terminal, fonts, activity, workbench, desktop]
lifecycle: contract
reviewed_at: "2026-11-08"
---
# Summary

Env App resolves terminal fonts per document. Default new preferences to bundled JetBrains Mono 12. Preserve saved IDs and sizes. Separate bundled and available local fonts. Mark saved choice with accessible pressed state. Show unavailable saved choices disabled.

# Contract

## One font resolver for every terminal surface
Share catalog and resolution across Activity, Workbench, container exec and settings previews.

Fallback never changes preferences.

## Preferences and shared terminal geometry
Keep Activity preferences local. Retain unknown IDs with visible fallback and unchanged protocol/storage.

Clip or pad when the grid does not fit. [The surface](../../internal/envapp/ui_src/src/ui/widgets/TerminalSessionRuntime.tsx) checks the backing store after split reconciliation, even if the box ends at its previous size and no resize notification fires. Commit the first visible frame on receipt. Repaint retained frames locally. Only the controller may resize the PTY. Compare the final grid intent with any in-flight request before the last settled size.

## Unified settings ownership
Settings → Terminal discovers sessions, Workbench widgets and live container exec. Gears pass exact session/widget IDs. Separate client defaults from shared widget fonts. Write widgets against fresh snapshot/revision, preserving placement. Never redirect removed targets to defaults. Current-session history requires existing controller. Settings never attaches or takes over. Scope radio groups per retained target. Resize viewport on resolved font change without recreating session.

## Settings presentation
Preview resolved font and current theme first. Keep one readable narrow column at 320px and 200% zoom.

# Boundaries

Runtime serves fonts and menus. Desktop updates alone cannot deploy them remotely.

Quick CI and final pre-push share Floeterm dependency checks including npm integrity and Go checksums.

# Evidence

- `redeven:scripts/check_floeterm_dependency_consistency.mjs` - Tests.
- `redeven:internal/envapp/ui_src/src/ui/services/terminalFonts.ts` - Source.
