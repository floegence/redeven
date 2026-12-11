---
type: Architecture Contract
title: App market consumption
tags: [architecture, plugins, market, release]
lifecycle: contract
reviewed_at: "2026-12-10"
---
# Summary

Redeven consumes complete public market generations and ordinary GitHub Release packages through released Host inspection/install APIs. Official/community classifications grant no privilege. Installed packages remain authoritative for permissions and presentation; optional adoption evidence affects discovery only.

# Contract

Start from validated cache. Refresh all ordered pages and inspected previews of one generation before replacing it. No per-plugin latest fan-out or partial fallback. Discover by numeric GitHub repo ID, fixed-commit `.redevplugin/index.json` and `<release-key>-v{version}`. Source/index use slug only: `build --release` compiles `github.repo.<repository-id>.<slug>` before bindings/build/hash without modifying source. Offline development needs no Git. Forks differ; rename/transfer retain identity. Local/upload/URL confer no provenance. Schema 11 retires non-derived current listings while retaining audit history, never aliases packages.

The host reads `/v1/catalog` and `/v1/apps/{app_id}` from the App market. Its local `/_redeven_proxy/api/app-market` routes return `apps` in `redeven.app_market_snapshot.v1`, with `app_id` and localized `app_name`. Details bind the selected generation. Icons bind the same App ID and SHA-256 digest as the verified catalog evidence.

Keep one release per App and channel. Opening Install shows verified presentation, version, size and access. Explicit consent starts download. The Host verifies the repository, release, tag, asset, identity, bytes and package/security/contract hashes. It rejects takeover and same-version replacement. The UI displays the slug and submits the generated ID. Installed manifests and contracts remain authoritative if a listing disappears.

## Author categories

Consume upstream category resolver/types. Missing category maps to `other`; invalid explicit or mismatched market evidence fails. Installed category comes from installed version, discovery from inspected release. Never infer category from names or permission from category/provenance.

## Network behavior

Use current product/system proxy and OS DNS/VPN. Singleflight,bounded backoff/jitter/cancellation/generation reconciliation prevent storms. Failures neither remove installs nor block Runtime; close only owned transports.

## Adoption statistics

Optional Worker/D1 GET/POST `/v1/adoptions` is separate from catalog. Count first successful install/deploy per Environment/item, not people/downloads; popular = 30 days, total since displayed coverage. Unknown is not zero/backfill. Self-reported, reset can recount. Exclude preview/download/failed/canceled/update/reinstall/personal/local-author.

App adoption events carry `kind: app`. The private outbox preserves its original storage and HMAC namespace so retries reuse the exact receipt ID across the terminology change.

Lazy product outbox avoids startup/install dependency. Persistent secret derives item-scoped HMAC; send only event ID, kind, stable item and time, no identity/path/token/cross-item linkage. Retain accepted/excluded for dedupe, bounded immutable retries across restart. Discovery 404 defers, only structured pre-coverage excludes. Worker verifies public IDs, dedupes exact replay, rejects changed reuse, rate-limits short-lived salted buckets without raw addresses.

Published 3.25.2 `ListPluginAudits` reads successful committed external installs with verified GitHub provenance and completion time. Advance cursor after durable record; don't inspect SQL/change install. Audit retention limits coverage. Templates keep transactional success after uninstall. No dependency on UI visibility.

Keep last-good optional stats, separate from catalog generation. Popular/total/updated/name across sources; passive updates retain order, explicit sort/filter/refresh/Environment rerank. Fixed metadata explains coverage/recent count without loading rows.

# Boundaries

[Lifecycle](redevplugin-package-lifecycle.md) owns authenticated platform authority and separates signed platform/runtime releases from unsigned ordinary plugins.

# Evidence

pluginmarket/service.go, pluginApi.ts, marketstats/store_test.go, redevpluginintegration/adoptions/live_release_e2e tests and market/MarketplaceLayout/Management browser suites cover published identity,audit/outbox restart/dedupe,category/localization and stable responsive ranking.
