---
type: Architecture Contract
title: Plugin market consumption
tags: [architecture, plugins, market, release]
lifecycle: contract
reviewed_at: "2026-11-13"
---
# Summary

Redeven consumes complete public market generations and ordinary GitHub Release packages through released Host inspection/install APIs. Official/community classifications grant no privilege. Installed packages remain authoritative for permissions and presentation; optional adoption evidence affects discovery only.

# Contract

Startup reads validated cache only. Refresh validates ordered pages/single generation/complete inspected previews, atomically replaces last-good data and retains it on failure. No capability headers, variants, per-plugin latest fan-out or incomplete fallback. Topic rechecks use numeric repository identity and fixed-commit `.redevplugin/index.json`, ordinary `<release-key>-v{version}` namespaces; no registration/signature/trust/declaration approval or special third-party route.

Publisher=`github.repo.<repository-id>`, plugin=`<publisher>.<slug>`. Source v1/index contain slug only, no compiled IDs; offline development needs no Git. `build --release` resolves source/compiles identity before bindings/build/hash without rewriting inputs; market/Host independently verify. Forks differ, rename/transfer retain identity, local/upload/direct URLs gain no provenance. Released verifier checks repository/release/tag/asset/bytes, rejects takeover/same-version replacement. Schema11 retires non-derived current listings while retaining audit history, never aliases/rewrites packages.

Retain one release/plugin/channel with bounded verified icons/presentation. Market neither proxies packages nor grants lifecycle; missing listings do not revoke installs. Inspection matches identity/version/package/security/contract hashes and repository/release/asset. UI displays returned short slug but submits exact generated ID, never parses labels. Review uses verified package presentation; installed manifest/contracts alone own installed facts.

## Author categories

ReDevPlugin3.28.0 owns category vocabulary: development,infrastructure,utilities,data,collaboration,productivity,games,lifestyle,health,education,finance,media,other. Missing=other, invalid explicit values fail. Source/build/inspection retain author value; no name inference. Market rejects mismatched category evidence. Product uses published types/resolver; installed category remains from installed version, discovery from current inspected release. Provenance/category are independent of authority.

## Network behavior

Use current product/system proxy and OS DNS/VPN. Singleflight,bounded backoff/jitter/cancellation/generation reconciliation prevent storms. Failures neither remove installs nor block Runtime; close only owned transports.

## Adoption statistics

Existing Worker/D1 serves optional GET/POST /v1/adoptions, separate from immutable catalog. Count first successful installation/deployment per environment/stable item, not downloads/people. Popular=30-day new environments,total=since displayed coverage. Unknown stays unknown; no backfill/fabricated zero. Self-reports are not fraud-proof and state reset may recount. Preview/download/failure/cancel/update/reinstall/personal copies/local-author packages do not inflate or gain provenance.

Runtime lazily opens product outbox so analytics failure cannot block startup/install. Persistent random secret derives item-scoped HMAC IDs. Receipt contains only event ID/kind/stable item/time, never user/environment/host/path/token/cross-item ID. Retain accepted/excluded rows for dedupe. Immutable bounded retry/deadline/backoff survives restart. Discovery404 defers without starvation; only structured pre-coverage excludes history. Market validates published IDs, deduplicates exact replay/rejects changed reuse,rate-limits with short-lived salted buckets without raw addresses.

Plugin collector uses published3.25.2 ListPluginAudits: committed failure-free external install,verified GitHub provenance,journal completion time. Advance bounded-page cursor only after durable recording; restart dedupes rereads. Never inspect SQL or affect install outcome. Audit retention limits coverage after prolonged failure: no exactly-once census. Templates retain transactional success independently of uninstall; reporters do not depend on UI visibility.

Optional failure retains last-good statistics. Inventory compares statistics independently of catalog generation. Sort popular/total/updated/name across provenance; explicit filters remain. Passive numbers preserve row order; explicit sort/filter/refresh or environment change rebuilds ranking. Fixed metadata geometry/tooltips expose sample/coverage/recent count/meaning without loading rows.

# Boundaries

[Lifecycle](redevplugin-package-lifecycle.md) owns authenticated platform authority and separates signed platform/runtime releases from unsigned ordinary plugins.

# Evidence

pluginmarket/service.go, pluginApi.ts, marketstats/store_test.go, redevpluginintegration/adoptions/live_release_e2e tests and market/MarketplaceLayout/Management browser suites cover published identity,audit/outbox restart/dedupe,category/localization and stable responsive ranking.
