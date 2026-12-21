---
type: Architecture Contract
title: App market consumption
tags: [architecture, plugins, market, release]
lifecycle: contract
reviewed_at: "2026-12-10"
---
# Summary

Redeven inspects complete market generations and ordinary GitHub Release packages through published Host APIs. Official and community apps have equal standing. Installed contracts govern permissions and presentation. Optional adoption data informs discovery alone.

# Contract

Replace cache atomically after validating one generation's ordered pages and previews. Avoid latest-check fanout. Discover numeric GitHub repo ID, pinned `.redevplugin/index.json` and `<release-key>-v{version}`. `build --release` derives `github.repo.<repository-id>.<slug>` before bindings/build/hash without modifying source/index slugs. Forks differ. Transfers and renames preserve identity. Offline development needs no Git. Local/upload/URL lack provenance. Schema 11 retires non-derived listings without aliases and retains audits.

Host maps `/v1/catalog` and `/v1/apps/{app_id}` to `/_redeven_proxy/api/app-market`. `redeven.app_market_snapshot.v1` returns `apps` with `app_id` and localized `app_name`. Pin details to generation and icons to verified App ID and SHA-256.

Keep one release per App/channel. Before download consent show verified presentation, slug, version, size and access. Submit generated ID. Host checks repository/release/tag/asset, identity, bytes and package/security/contract hashes. Reject takeover and same-version changes. Delisting preserves authority.

## Author categories

Resolve installed or inspected categories upstream. Default missing to `other`. Reject mismatches and invalid evidence. Names imply no category. Categories and provenance grant nothing.

## Network behavior

Honor product/system proxy and OS DNS/VPN. Coalesce reads, reconcile generations and bound backoff with jitter and cancellation. Failure preserves installs and Runtime. Close only owned transports.

## Adoption statistics

Optional Worker/D1 GET/POST `/v1/adoptions` counts first successful install/deploy per Environment/item. Exclude previews, downloads, failures, cancellations, updates, reinstalls, personal and local-author work. Popular spans 30 days, total since displayed coverage. Never backfill or zero unknowns. Resets can repeat self-reports.

Retain original private outbox and item-scoped HMAC namespace for stable `kind: app` receipts. Initialize lazily outside startup/install. Send only event ID, kind, stable item and time. Persist accepted/excluded dedupe and bounded immutable retries across restart. Defer discovery 404. Exclude only structured pre-coverage. Verify public IDs, dedupe exact replay, reject changed reuse and rate-limit short-lived salted buckets without raw addresses.

Published 3.25.2 `ListPluginAudits` supplies committed external installs with verified GitHub provenance and completion time. Advance cursor after durable recording within audit retention. Avoid SQL and install changes. Template success survives uninstall. Neither path requires visible UI.

Retain last good statistics apart from catalog generation. Rank across sources by popular/total/updated/name. Rerank only on explicit sort/filter/refresh or Environment change. Explain coverage and recent count outside rows.

# Boundaries

[Lifecycle](redevplugin-package-lifecycle.md) owns authenticated platform authority and separates signed platform/runtime releases from unsigned ordinary plugins.

# Evidence

`pluginmarket/service.go`, `appApi.ts`, `marketstats/store_test.go`, redevpluginintegration adoptions/live_release_e2e and market/MarketplaceLayout/Management browser suites check identity, durable deduplication, categories, locales and responsive ranking.
