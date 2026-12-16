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

Refresh validated cache atomically with all ordered pages and inspected previews of one generation. Never fan out latest checks. Discover by numeric GitHub repo ID, commit-pinned `.redevplugin/index.json` and `<release-key>-v{version}`. Source/index use slugs. `build --release` derives `github.repo.<repository-id>.<slug>` before bindings/build/hash, leaving source intact. Forks differ, renames/transfers persist. Offline development needs no Git. Local/upload/URL lack provenance. Schema 11 retires non-derived listings, preserving audits without aliases.

Host maps `/v1/catalog` and `/v1/apps/{app_id}` to `/_redeven_proxy/api/app-market`. `redeven.app_market_snapshot.v1` returns `apps` with `app_id` and localized `app_name`. Pin details to generation and icons to verified App ID and SHA-256.

Keep one release per App/channel. Show verified presentation, slug, version, size and access before download consent. Submit generated ID. Host verifies repository/release/tag/asset, identity, bytes and package/security/contract hashes. Reject takeover and same-version changes. Delisting preserves installed authority.

## Author categories

Use upstream resolver/types on installed version or inspected release. Default missing to `other`. Reject invalid or mismatched evidence. Names cannot imply category, nor categories or provenance imply grants.

## Network behavior

Honor product/system proxy and OS DNS/VPN. Coalesce reads, reconcile generations and bound backoff with jitter and cancellation. Failure preserves installs and Runtime. Close only owned transports.

## Adoption statistics

Optional Worker/D1 GET/POST `/v1/adoptions` is separate from catalog. Count first successful install/deploy per Environment/item, not people/downloads; popular = 30 days, total since displayed coverage. Unknown is not zero/backfill. Self-reported, reset can recount. Exclude preview/download/failed/canceled/update/reinstall/personal/local-author.

App adoption events carry `kind: app`. The private outbox preserves its original storage and HMAC namespace so retries reuse the exact receipt ID across the terminology change.

Lazy product outbox avoids startup/install dependency. Persistent secret derives item-scoped HMAC; send only event ID, kind, stable item and time, no identity/path/token/cross-item linkage. Retain accepted/excluded for dedupe, bounded immutable retries across restart. Discovery 404 defers, only structured pre-coverage excludes. Worker verifies public IDs, dedupes exact replay, rejects changed reuse, rate-limits short-lived salted buckets without raw addresses.

Published 3.25.2 `ListPluginAudits` reads successful committed external installs with verified GitHub provenance and completion time. Advance cursor after durable record; don't inspect SQL/change install. Audit retention limits coverage. Templates keep transactional success after uninstall. No dependency on UI visibility.

Keep last-good optional stats, separate from catalog generation. Popular/total/updated/name across sources; passive updates retain order, explicit sort/filter/refresh/Environment rerank. Fixed metadata explains coverage/recent count without loading rows.

# Boundaries

[Lifecycle](redevplugin-package-lifecycle.md) owns authenticated platform authority and separates signed platform/runtime releases from unsigned ordinary plugins.

# Evidence

`pluginmarket/service.go`, `appApi.ts`, `marketstats/store_test.go`, redevpluginintegration adoptions/live_release_e2e and market/MarketplaceLayout/Management browser suites check identity, durable deduplication, categories, locales and responsive ranking.
