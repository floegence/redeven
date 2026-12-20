---
type: UI Contract
title: Redi model and navigation presentation
tags: [ai, flower, models, navigation]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Distinguish Desktop and Environment sources, unavailable models and first setup. Notify transient action failures and retain canonical failures in timeline. Anchor the picker to logical trigger start with Floe's published layer API and clamp to surface bounds.

# Contract

## Mechanism

Show model label without spinner. After first receipt display frozen choices read-only until thread settings arrive. Never reuse them for authority or other threads. Preserve labels and overflow except on real viewport/settings changes. Exclude disabled providers before grouping, search or alias folding. Keep enabled order and unavailable diagnostics. Freeze closing menu until unmount, refocusing visible trigger/More. Distinguish `not_configured`, `missing_keys`, `empty` and transport/protocol errors.

## Model identity and recovery

Thread snapshots/lists/patches carry `model_id` and `reasoning_selection`. Show missing models disabled, ungrouped and unreplaced. Disabled current providers retain label, status and picker. Send explains options. Confirmed replacement repairs one thread and restores unmoved draft focus. Re-enable from directory. Never default from history. [Reasoning selection](../ai/model-reasoning-runtime.md#selection-controls) governs drafts, loading and submission.

## Web search presentation
Only the [model directory](../ai/model-directory-and-selection.md) server's read-only `web_search` projection enables the shared badge. Ignore brands and names.

## Permission and navigation
Below 768px keep permission status and selection in composer More with overflow controls. Disable only permission during save. Prevent duplicates, merge authoritative response and restore confirmed value on failure.

Switch warm sessions without remounting the provider, transcript or composer. Resolve embedded scope and requested thread together, once per navigation. Remember reading state before entering a draft so returning to a warm chat presents its content without an intervening blank or stale frame. Discard stale loads.

# Boundaries

Existing threads launch from their own `model_id`, `reasoning_selection` and `permission_type`. Write changes to thread settings. Keep draft overrides connection-local and separate from Environment defaults.

The compact header reuses one selector and requested, committed, content-presented order.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/pages/ProjectPresentation.browser.test.tsx` - Embedded reads and frame-by-frame return from drafts.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.modelMenu.browser.test.tsx` - New/existing, five widths, catalog order, exit, keyboard and delayed focus.
- `redeven:desktop/scripts/check-flower-model-picker.mjs` - Built Electron desktop/narrow frames and process cleanup.
