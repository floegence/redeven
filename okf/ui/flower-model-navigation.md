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
The composer always keeps its model label visible without an availability spinner or busy status.

After a first-send receipt and before thread settings arrive, the composer displays the accepted request's frozen choices read-only. They do not authorize actions or initialize other threads. Confirmed settings take precedence. Sending, running and settling keep unchanged toolbar labels and overflow placement stationary; real setting or viewport changes can reflow them.

The composer and contextual launcher exclude disabled providers before grouping, searching and folding aliases. Enabled providers keep their catalog order and their unavailable models retain diagnostic labels. The composer scrolls within its existing viewport and freezes the closing menu until unmount. Ordinary selection restores focus to the visible model entry or More button after saving and dismissal.

Runtime status distinguishes no Desktop provider (`not_configured`), configured but unavailable keys or catalog (`missing_keys` or `empty`), and actual connection or protocol errors.

## Model identity and recovery
Thread snapshots, list items, and patches carry `model_id` and `reasoning_selection` as thread defaults. The last is a disabled, ungrouped display of a thread's missing model; Flower never silently replaces it.

When the current thread model belongs to a disabled provider, its existing toolbar button keeps the model label, a compact disabled status and the picker affordance. The menu explains the reason above its management footer. Sending a draft opens the picker. Selecting a replacement repairs only this thread and returns focus to its draft after confirmation unless the user has moved focus. Re-enabling the original provider restores its availability from the directory. Historical use alone does not affect the composer.

See [reasoning selection ownership](../ai/model-reasoning-runtime.md#selection-controls) for loading, draft, and submission rules.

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
