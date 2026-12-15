---
type: AI Configuration Contract
title: Model directory and selection
tags: [ai, models, providers, settings]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Runtime owns atomic metadata. Background refresh is disclosed, opt-in and excludes OpenRouter. Runtime uses `runtime/model-catalog` and resolves shipped defaults on read. Identity-only unreviewed models require configuration. OpenAI-compatible inventories use Floret's public `ParseOpenAIModelMetadata`.

# Contract

Keep selection, sparse overrides, custom models and default identity separate from metadata and visibility. Refresh atomically or reject conflicting metadata unchanged. Retain full wire IDs, provenance and explicit limits/modalities/tools/efforts across restart; only reported fields override current reviewed defaults. A reasoning boolean does not imply effort controls. Unknown models need explicit serving facts and selection. Cloud uses its catalog protocol without dispatch discovery; special inventories retain their own contracts.

The inventory stores endpoint-supplied display names. ID-only responses inherit the reviewed name at read time. Older snapshots with the matching shipped name, wire ID and historical reasoning provenance also follow the current revision. Retired presets stay unavailable. Startup validates saved effort overrides against their historical capabilities without transferring them to custom models or other wire IDs.

Floret filters unfamiliar effort names during OpenAI inventory parsing, not when validating user selections. Keep the model and its recognized levels, including `persistent` when advertised. An all-unknown list overrides shipped effort controls without exposing a choice. Never downgrade or forward an unsupported selection.

Settings show unknown capabilities, usable input budget and warnings above endpoint limits. Reset restores endpoint facts. Provider editor and personal defaults share one read per revision, not edit permissions. Switch using acknowledged configuration; disabling a provider retains saved model ID. Same-owner failure keeps confirmed settings, Retry only reads; changed authority retires form/results.

Both `GET /api/ai/models` modes return unfiltered `provider_catalogs` and `provider_defaults`, not availability. Keep drafts/settings editable before setup. A selected platform with failed discovery offers model-check recovery, not first-use setup or substitution. `LoadForStartup` freezes supported legacy choices without waiting for discovery or migrating current profiles.

Group searchable keyboard-accessible rows by provider; show unavailable reasons, not technical capability inventories. Use 44px touch targets, preserve focus/aliases on refresh. Shared Flower renders pinned theSVG assets from `assets/flower_provider_icons.json`, verified by notice generator. Mask monochrome marks, preserve color bytes; both Kimi sources share mark, `chatglm` displays Z.ai, compatible endpoints use protocol mark without asserting identity. No per-host SVG or CDN.

## Portable model profiles

Exchange version-1 JSON, not Runtime config; see [gateway example](../../examples/flower-model-profile.json). Endpoint must be reachable from the selected Runtime. Local provider ID binds credentials, model name binds thread, `wire_model_name` is literal upstream ID. Publish ordered `models` or reviewed `model_selection.selected_models` with sparse overrides/custom definitions. State real serving limits; discovery never expands selection or transfers entitlement.

Import JSON reviews endpoints, default, selected and removed models. Add preserves other sources/default; Replace retains original local profile for Restore. Never change Desktop/authorized Cloud sources, existing thread IDs or move credentials. Mark existing local sources connected once. `redeven://flower/models/import` opens Settings only; user chooses file and reviews. When switching away retain only connection fingerprint beside the existing secret store; a different endpoint cannot claim the key. Account profiles need authorized local registration.

`redeven models schema` and `validate --file` are offline. `diff --mode replace|restore` neither contacts provider nor writes. `apply` needs reviewed revision, re-diff if stale. `--file -` reads stdin; `export [--provider ID]` writes JSON to stdout; `--state-root` targets a running Runtime. Export configuration only, never secret values, account IDs, leases, history or URL credentials/query secrets.

# Boundaries

Desktop/Env consume Runtime's authorized inventory. Floret owns provider-neutral gateway metadata parsing. Redeven consumes its published release; no conversation schema or storage change is added.

# Evidence

- `redeven:internal/ai/model_catalog_manager.go`
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.modelMenu.browser.test.tsx`
