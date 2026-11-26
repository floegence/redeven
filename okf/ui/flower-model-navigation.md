---
type: UI Contract
title: Flower model and navigation presentation
tags: [ai, flower, models, navigation]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Flower separates Desktop/environment sources, unavailable models and first setup. Transient action failures use notifications; canonical failures remain in their timeline. The model picker aligns to the logical start edge of its trigger through the published Floe anchored-layer API, retaining surface boundary clamping.

# Contract

## Mechanism

Keep model label visible without spinner. After first-send receipt, show frozen choices read-only until confirmed thread settings arrive. Never authorize from them or initialize another thread. Keep labels and overflow stable through execution; real viewport/setting changes may reflow. Exclude disabled providers before grouping/search/alias folding. Preserve enabled order and unavailable diagnostics, freeze closing menu through unmount and restore focus to visible trigger/More. Distinguish `not_configured`, `missing_keys`, `empty` and actual transport/protocol failure.

## Model identity and recovery

Thread snapshots/list/patches carry `model_id` and `reasoning_selection`. Display missing model disabled and ungrouped, never replace silently. Disabled current provider keeps toolbar label, status and picker; Send opens explanation and choices. Confirmed replacement repairs only that thread and refocuses draft unless user moved focus. Re-enable restores from directory. Historical use is not a default. [Reasoning selection](../ai/model-reasoning-runtime.md#selection-controls) owns draft/loading/submission.

## Web search presentation
Model choices display the shared search badge from the server's readonly `web_search` projection. A provider brand or frontend model name never enables search. See [model directory ownership](../ai/model-directory-and-selection.md).

## Permission and navigation
Below the 768px viewport breakpoint, the composer keeps permission status and selection in its own More panel, alongside any other overflow controls.

Saving disables only the permission control, prevents duplicate requests, merges the authoritative settings response, and restores the confirmed value on failure.

Warm sessions switch without provider or transcript remount and stale loads cannot replace the current thread.

# Boundaries

Flower does not treat the global model or permission as an existing-Thread launch override. After creation, its `model_id`, `reasoning_selection`, and `permission_type` are authoritative; Thread changes write to its settings, while new-thread overrides stay connection-local and never update environment defaults.

The header switcher is only a product-specific compact presentation; it does not create a second selected-thread owner or change the requested, committed, and content-presented ordering.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.modelMenu.browser.test.tsx` - New/existing threads across five widths, catalog order, exit geometry, keyboard and delayed-save focus.
- `redeven:desktop/scripts/check-flower-model-picker.mjs` - Built Electron picker acceptance at desktop and narrow widths, with per-frame geometry and owned-process cleanup.
