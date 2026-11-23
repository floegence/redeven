---
type: Architecture Contract
title: Plugin market consumption
tags: [architecture, plugins, market, release]
lifecycle: contract
reviewed_at: "2026-11-22"
---
# Summary

Redeven consumes complete public market generations and ordinary GitHub Release packages through released Host inspection/install APIs. Official/community classifications grant no privilege. Installed packages remain authoritative for permissions and presentation; optional adoption evidence affects discovery only.

# Contract

Startup reads validated cache only. Refresh validates ordered pages/single generation/complete inspected previews, atomically replaces last-good data and retains it on failure. No capability headers, variants, per-plugin latest fan-out or incomplete fallback. Topic rechecks use numeric repository identity and fixed-commit `.redevplugin/index.json`, ordinary `<release-key>-v{version}` namespaces; no registration/signature/trust/declaration approval or special third-party route.

Publisher=`github.repo.<repository-id>`, plugin=`<publisher>.<slug>`. Source v1/index contain slug only, no compiled IDs; offline development needs no Git. `build --release` resolves source/compiles identity before bindings/build/hash without rewriting inputs; market/Host independently verify. Forks differ, rename/transfer retain identity, local/upload/direct URLs gain no provenance. Released verifier checks repository/release/tag/asset/bytes, rejects takeover/same-version replacement. Schema11 retires non-derived current listings while retaining audit history, never aliases/rewrites packages.

Retain one release/plugin/channel with bounded verified icons/presentation. Opening Install shows version, size and declared access without fetching the archive. Validate the displayed summary with ReDevPlugin's canonical digest; resource ceilings are not install grants. Explicit consent starts the download. The Host binds the archive, package, security and contract hashes, identity/version and repository/release/asset to the selection before installation. Market neither proxies packages nor grants lifecycle; missing listings do not revoke installs. Installed manifest/contracts alone own installed facts. UI displays the short slug but submits the generated ID, never a parsed label.

## Author categories

ReDevPlugin3.28.0 owns category vocabulary: development,infrastructure,utilities,data,collaboration,productivity,games,lifestyle,health,education,finance,media,other. Missing=other, invalid explicit values fail. Source/build/inspection retain author value; no name inference. Market rejects mismatched category evidence. Product uses published types/resolver; installed category remains from installed version, discovery from current inspected release. Provenance/category are independent of authority.

## Network behavior

Use current product/system proxy and OS DNS/VPN. Singleflight,bounded backoff/jitter/cancellation/generation reconciliation prevent storms. Failures neither remove installs nor block Runtime; close only owned transports.

## Adoption statistics

Optional Worker/D1 GET/POST `/v1/adoptions` is separate from catalog. Count first successful install/deploy per Environment/item, not people/downloads; popular = 30 days, total since displayed coverage. Unknown is not zero/backfill. Self-reported, reset can recount. Exclude preview/download/failed/canceled/update/reinstall/personal/local-author.

Lazy product outbox avoids startup/install dependency. Persistent secret derives item-scoped HMAC; send only event ID, kind, stable item and time, no identity/path/token/cross-item linkage. Retain accepted/excluded for dedupe, bounded immutable retries across restart. Discovery 404 defers, only structured pre-coverage excludes. Worker verifies public IDs, dedupes exact replay, rejects changed reuse, rate-limits short-lived salted buckets without raw addresses.

Published 3.25.2 `ListPluginAudits` reads successful committed external installs with verified GitHub provenance and completion time. Advance cursor after durable record; don't inspect SQL/change install. Audit retention limits coverage. Templates keep transactional success after uninstall. No dependency on UI visibility.

Keep last-good optional stats, separate from catalog generation. Popular/total/updated/name across sources; passive updates retain order, explicit sort/filter/refresh/Environment rerank. Fixed metadata explains coverage/recent count without loading rows.

# Boundaries

[Lifecycle](redevplugin-package-lifecycle.md) owns authenticated platform authority and separates signed platform/runtime releases from unsigned ordinary plugins.

# Evidence

pluginmarket/service.go, pluginApi.ts, marketstats/store_test.go, redevpluginintegration/adoptions/live_release_e2e tests and market/MarketplaceLayout/Management browser suites cover published identity,audit/outbox restart/dedupe,category/localization and stable responsive ranking.
