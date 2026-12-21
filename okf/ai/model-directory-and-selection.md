---
type: AI Configuration Contract
title: Model directory and selection
tags: [ai, models, providers, settings]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Runtime stores atomic metadata in `runtime/model-catalog`, resolving shipped defaults on read. Disclose opt-in background refresh. OpenRouter is excluded. Unreviewed IDs alone require configuration. Parse compatible inventories with Floret `ParseOpenAIModelMetadata`.

# Contract

Keep selection, overrides, custom models and defaults separate from visibility/metadata. Reject refresh conflicts atomically. Persist wire IDs, provenance, limits, modalities, tools and efforts. Only reported facts override defaults. Unknown IDs need serving facts and explicit selection. Cloud uses its catalog without dispatch discovery. Honor special inventories.

Store endpoint names. ID-only responses and older snapshots matching shipped name, wire ID and historical reasoning provenance inherit current names. Retired presets remain unavailable. Validate legacy effort only for that identity.

Floret retains known OpenAI efforts including advertised `persistent`. All-unknown lists suppress shipped controls. Booleans imply no levels. Reject unsupported choices.

Show unknowns, usable budget and endpoint warnings. Reset restores endpoint facts. Editor and defaults share one read per revision with distinct rights. Use acknowledged settings. Disable retains ID. Preserve settings on same-owner failure. Retry reads only. Retire forms/results on authority change.

Both `GET /api/ai/models` modes return unfiltered `provider_catalogs` and `provider_defaults`. Allow pre-setup edits. Offer model check on platform discovery failure without substitution. `LoadForStartup` freezes supported legacy choices without waiting or migrating current profiles.

Group searchable keyboard rows by provider. Include unavailable reasons, 44px targets and stable focus/aliases. Redi uses notice-verified theSVG marks from `assets/flower_provider_icons.json` only. Mask monochrome, preserve color. Share Kimi mark. Label `chatglm` Z.ai and compatible endpoints by protocol.

## Portable model profiles

Version-1 [JSON](../../examples/redi-model-profile.json) needs a Runtime-reachable endpoint. Provider ID binds credentials, model name binds threads, `wire_model_name` is literal. Declare limits and ordered `models` or reviewed `model_selection.selected_models` with sparse overrides/custom entries. Discovery grants nothing.

Review endpoints, default, selections and removals. Add preserves other sources/default. Replace saves original for Restore. Preserve Desktop, authorized Cloud, thread IDs and credential ownership. Mark existing local sources connected once. `redeven://flower/models/import` opens Settings file review. Switch with only connection fingerprint beside secrets. Never transfer keys between endpoints. Accounts need authorized local registration.

`redeven models schema` and `validate --file` work offline. `diff --mode replace|restore` avoids provider calls/writes. `apply` requires reviewed revision. Re-diff conflicts. `--file -` reads stdin. `export [--provider ID]` prints JSON excluding secrets, account IDs, leases, history and URL credentials/query secrets. `--state-root` targets live Runtime.

# Boundaries

Desktop/Env consume authorized inventory. Floret owns neutral parsing. Preserve conversation/storage schemas.

# Evidence

- `redeven:internal/ai/model_catalog_manager.go`
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.modelMenu.browser.test.tsx`
