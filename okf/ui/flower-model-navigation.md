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

Keep labels spinner-free. Freeze read-only choices from first receipt until settings arrive. Never reuse as authority or across threads. Change labels/overflow only for viewport/settings changes. Filter disabled providers before grouping, search and alias folding. Preserve enabled order and diagnostics. Freeze exiting menu until unmount, refocusing trigger/More. Distinguish `not_configured`, `missing_keys`, `empty` and transport/protocol errors.

## Model identity and recovery

Thread snapshots/lists/patches carry `model_id` and `reasoning_selection`. Keep missing models disabled, ungrouped and unreplaced. Retain label, status and picker for disabled current providers. Send explains options. Confirm replacement per thread and restore unmoved draft focus. Re-enable via directory. Never default from history. See [Reasoning selection](../ai/model-reasoning-runtime.md#selection-controls).

## Web search presentation
Only server-projected `web_search` in the [model directory](../ai/model-directory-and-selection.md) enables the badge.

## Permission and navigation
Below 768px move permission status and picker to composer More. Save once, disabling only permission. Merge confirmed state or revert on failure.

Keep provider, transcript and composer mounted across warm sessions. Resolve scope and thread once together. Save reading state before draft entry. Return without blank or stale frames. Reject stale loads.

# Boundaries

Launch existing threads with their own `model_id`, `reasoning_selection` and `permission_type`. Persist edits in thread settings. Draft overrides stay connection-local, separate from Environment defaults.

One compact selector tracks request, commit and presentation in order.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/pages/ProjectPresentation.browser.test.tsx` - Draft return frames.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.modelMenu.browser.test.tsx` - Five widths, exit, keys and focus.
- `redeven:desktop/scripts/check-flower-model-picker.mjs` - Electron frames and cleanup.
