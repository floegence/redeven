---
type: Architecture Contract
title: Plugin market consumption
tags: [architecture, plugins, market, release]
lifecycle: contract
reviewed_at: "2026-11-13"
---
# Summary

Redeven consumes one complete public market representation. Official and community are display classifications, not admission privileges. Packages remain ordinary `.redevplugin` assets in GitHub Releases; every installation uses the released Host inspection and durable installation APIs.

# Contract

- Startup reads the validated local cache without waiting for the market. Refresh uses ordered pages, one generation, complete inspection-derived previews, and atomic last-known-good replacement. No client capability headers, compatibility variants, per-plugin latest fan-out, or incomplete-entry fallback exists.
- Discovery uses the `redevplugin` GitHub topic plus rechecks of already indexed repository identities. A fixed-commit `.redevplugin/index.json` selects ordinary packages in independent `<release-key>-v{version}` namespaces. No developer registration, plugin signatures, publisher trust, declaration approval, or separate third-party client path is required.
- GitHub publishers are generated as `github.repo.<numeric-repository-id>` and plugins as `<publisher-id>.<slug>`. Source manifests use `redevplugin.source.v1` with `plugin.slug`; raw index entries use `slug`. Neither contains numeric repository IDs or generated identity. Offline local development needs no Git repository. `build --release` resolves the actual source and compiles identity before bindings/build/hash, without mutating source or index; the market and Host independently check that source. Forks receive distinct IDs; rename/transfer retains the same repository identity. Local/upload/direct-URL declarations never acquire GitHub provenance.
- Ingest uses the released verifier and rechecks repository, release, tag commit, asset identity and bytes. Reject cross-repository plugin-ID takeover and same-version replacement. Failed scans retain the last valid projection. Market schema 11 retires old non-derived current listings while preserving ingest/audit history; it never renames package bytes or creates aliases.
- Market retains one release per plugin/channel and bounded verified presentation/icons. It never proxies packages or grants lifecycle authority. Unavailable listings constrain discovery without revoking installations.
- Inspection matches publisher/plugin/version, package/security/contract hashes and repository/release/asset identities. Both classifications share review and commit.
- Repository selection displays the returned short slug and submits the exact generated plugin ID. It never parses labels into identity; verified package presentation becomes authoritative during review.
- Installed presentation and permission requirements come from the installed package and Host-verified contracts. Newer market metadata cannot replace installed declarations or authorization facts.

## Author categories

ReDevPlugin 3.28.0 owns `presentation.category` and the fixed primary-category vocabulary: development, infrastructure, utilities, data, collaboration, productivity, games, lifestyle, health, education, finance, media and other. Omission means other; invalid explicit values fail validation. Source compilation, package inspection and installed manifests preserve the author value without name/keyword inference. The market derives one category from verified inspection and rejects mismatched ingest evidence. Redeven uses the published category type/list/resolver in Center and Applications filters. Installed entries use their installed manifest category even when a newer market release changes category; discovery uses the current verified market category. Classification is independent of official/community provenance and grants no authority.

## Network behavior

Market and package requests use the product network adapter, current environment/system proxy policy, and OS DNS/VPN routing. Startup stays cache-only. Singleflight, bounded backoff, jitter, cancellation, and generation reconciliation avoid request storms. Network failures cannot remove installed state or block ordinary Runtime startup. The service closes only transports it owns.

## Adoption statistics

The existing Worker/D1 serves `GET /v1/adoptions` separately from immutable catalog generations and accepts bounded `POST /v1/adoptions` receipts. No new GitHub repository is needed. The UI labels successful installations/deployments, not asset downloads or people. Popularity means new adopting environments over the last 30 days; cumulative adoption is the total since the displayed coverage start. Missing evidence remains unknown, never invented zero or backfilled history. Counts are self-reported, not a fraud-proof unique-user metric; resetting environment state can count again.

One environment contributes once per stable plugin/template ID after a confirmed successful initial installation. Preview, package download, failures, cancellation, updates, reinstall and personal-template copies do not inflate counts. Names never identify an item. Local-only/author-preview plugins do not acquire marketplace provenance.

Redeven lazily opens its own outbox in background work, so analytics storage failure cannot block startup. The outbox has a persistent random secret and item-scoped HMAC event IDs. Receipts contain only event ID, kind, stable item ID and first-success time; no environment/user ID, hostname, path, token or cross-item identifier is sent. Accepted/excluded rows remain for reinstall deduplication. Immutable retries, bounded batches, deadlines and backoff survive restart. Discovery-lag 404s defer without dropping evidence or starving other items; only a structured pre-coverage response excludes historical receipts. The market deduplicates exact replays, rejects changed reuse, validates published identities and uses short-lived salted network rate-limit buckets without retaining raw addresses.

The plugin adapter reads retained audit evidence through ReDevPlugin 3.25.2's public `ListPluginAudits` API, filtering committed, failure-free external-package `install` with verified GitHub provenance and journal completion time. Bounded pages advance the collector cursor only after durable recording; restart rereads retained evidence with outbox deduplication. It never inspects platform SQL or lets analytics delivery affect installation results. Audit retention bounds recovery after prolonged local collector failure; this is coverage-limited evidence, not an exactly-once census. Service-template success evidence is transactional and retained independently of uninstall. Reporters are Runtime-owned, independent of component visibility.

Cached catalogs retain last-good statistics when optional collection fails. Plugin inventory refresh compares adoption evidence independently of immutable catalog generation, including passive background updates. Sorting offers popular, total, updated and name across official/community items; explicit filters remain. Passive updates preserve existing row positions; changing environment authority resets the ranking snapshot. Fixed-height statistics and existing controls avoid new loading text or geometry shifts. Tooltips expose sample time, coverage, recent count and metric meaning.

# Boundaries

Market owns discovery; Redeven owns presentation and authenticated scheduling. [Lifecycle](redevplugin-package-lifecycle.md) defines platform authority and distinguishes platform/runtime signatures from unsigned plugins.

# Evidence

- `redeven:internal/pluginmarket/service.go` - Source.
- `redeven:internal/envapp/ui_src/src/ui/plugins/pluginApi.ts` - Unified lifecycle client.

- `internal/marketstats/store_test.go`: item-scoped identity, durable deduplication, immutable delivery, restart, malformed acknowledgements and fail-closed schema drift.
- `internal/redevpluginintegration/adoptions_test.go`, `live_release_e2e_test.go`: authoritative initial-install filtering, failed-write cursor recovery across audit pages, and published real-plugin installation/restart reporting.
- `internal/envapp/ui_src/src/ui/market/`: cross-source ordering and stable responsive presentation tests.
- `PluginMarketplaceLayout.browser.test.tsx`, `PluginManagement.browser.test.tsx`: all six everyday categories across official/community discovery, installed inventory and application launchers; localized category search, stable tab geometry, and menus within a 320px viewport in every shipped locale.
