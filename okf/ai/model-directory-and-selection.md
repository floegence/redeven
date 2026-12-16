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

Separate selection, sparse overrides, custom models and defaults from visibility and metadata. Reject refresh conflicts atomically. Persist full wire IDs, provenance and explicit limits, modalities, tools and efforts. Only reported fields override reviewed defaults. Unknown models require explicit serving facts and selection. Cloud uses its catalog without dispatch discovery. Special inventories follow their own contracts.

Store endpoint names. ID-only responses and older snapshots matching shipped name, wire ID and historical reasoning provenance inherit current names. Keep retired presets unavailable. Validate saved effort against historical capabilities only for that identity.

Floret filters unknown OpenAI inventory efforts, preserving recognized levels including advertised `persistent`. All-unknown lists suppress shipped controls. A boolean implies no levels. Reject unsupported user selections.

Show unknowns, usable input budget and endpoint-limit warnings. Reset restores endpoint facts. Provider editor and personal defaults share one read per revision with distinct edit rights. Use acknowledged config. Disabling retains model ID. Same-owner failure keeps confirmed settings. Retry reads only. Authority change retires forms and results.

Both `GET /api/ai/models` modes expose unfiltered `provider_catalogs` and `provider_defaults` independently of availability. Allow edits before setup. Failed selected-platform discovery offers model check without substitution. `LoadForStartup` freezes supported legacy choices without waiting or migrating current profiles.

Group searchable keyboard rows by provider with unavailable reasons, 44px touch targets and stable focus/aliases. Shared Flower uses notice-verified theSVG marks from `assets/flower_provider_icons.json` only. Mask monochrome, preserve color. Both Kimi sources share one mark. Show `chatglm` as Z.ai and compatible endpoints by protocol only.

## Portable model profiles

Version-1 [JSON](../../examples/flower-model-profile.json) requires a Runtime-reachable endpoint. Provider ID binds credentials, model name binds threads, `wire_model_name` is literal. Declare serving limits and ordered `models` or reviewed `model_selection.selected_models` with sparse overrides/custom entries. Discovery grants neither selection nor entitlement.

Review endpoints, default, selected and removed models. Add preserves other sources/default. Replace retains original local profile for Restore. Preserve Desktop and authorized Cloud sources, thread IDs and credential ownership. Mark existing local sources connected once. `redeven://flower/models/import` opens Settings for file choice and review. On switching retain only connection fingerprint beside stored secrets. Never transfer keys across endpoints. Account profiles require authorized local registration.

`redeven models schema` and `validate --file` work offline. `diff --mode replace|restore` avoids provider calls and writes. `apply` requires reviewed revision, re-diff on conflict. `--file -` reads stdin. `export [--provider ID]` writes JSON to stdout excluding secrets, account IDs, leases, history and URL credentials/query secrets. `--state-root` targets a running Runtime.

# Boundaries

Desktop/Env consume authorized Runtime inventory. Floret owns provider-neutral parsing. Keep conversation and storage schemas intact.

# Evidence

- `redeven:internal/ai/model_catalog_manager.go`
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.modelMenu.browser.test.tsx`
