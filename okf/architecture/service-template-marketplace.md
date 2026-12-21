---
type: Runtime Contract
title: Service template marketplace discovery and acquisition
tags: [architecture, templates, marketplace, acquisition, desktop]
lifecycle: contract
reviewed_at: "2026-11-09"
---
# Summary

Markets show discovery evidence. Deployment requires authorization. Acquire immutable originals through published Desktop/Runtime APIs and verify source and modes. Preserve validated catalog through refresh failures. Track first successful adoption independently of service state.

# Contract

## Discovery and authority

Worker discovers `redeven-service-template` topics. SDK reads root or direct `templates/<name>`. Require higher revisions for changed default-branch bytes. Probe failure leaves availability uncertain. Desktop privilege requires exact official bytes/modes and upstream release. Recheck digest on reopen.

Require read for GET and full permission for discovery/POST refresh. Validate generation order, identity, redirects, regressions and pages before atomic Environment replacement. Pin both source classes. Reserve embedded originals for legacy instances and exact runtime-profile authority.

## Acquisition and deployment

Deploy opens 15-minute owner review by repository/ref/path. Pin numeric ID, commit and directory digest in expected/snapshot.source. Runtime checks originals. Published 0.8.2 anonymous commit codeload checks metadata, bytes and modes without REST quota. Reject size/path/collision/LFS/unsupported inputs. No extraction, moving ref or fallback. Credentialed/unpinned requests use scoped API credentials without redirects.

Disclose source, digest, execution and notices before consent. Preserve draft, release and identity on expiry/rejection. Fence reads on cancel/Environment change. Block active conflicts and pending requests. Only [Install admission](managed-web-services.md#install-admission) commits acceptance and receipt. Reconcile unknowns without replay.

## Browsing and identity

Filter provenance and Host/Container/Compose type. Open exact active IDs even stopped. Copies/detached services never mark originals. Use SDK numeric repository/document identity. Default to `<StateDir>/apps/managed-web-services/instances/<service ID>/workspace`, preserving saved/external paths. Check family uniqueness at preflight and admission.

Search normalized terms across localized metadata, source, path and release. Count facets before type filtering. Refresh retains query, category and requested identity even when empty. Save/import opens cleared My templates. Keep Deploy reachable. See [continuity](../ui/page-loading-continuity.md).

## Adoption and ranking

Registry schema 9 records original install/retry success atomically with terminal operation, surviving uninstall. Exclude failures, cancellation, interruption, updates and personal copies. Share [statistics outbox](plugin-market-consumption.md#adoption-statistics) rankings (30-day and total adoption, update and name) and coverage across sources. Keep personal library separate.

# Boundaries

Upstream owns acquisition, parser, compatibility and bytes. Host owns authorization, UI and lifecycle. Write spec 7 despite v6 readers. [Publication](managed-web-service-templates.md) owns formats.

# Evidence

Registry/managedwebservice tests check cache, pins and atomicity. `TestOfficialTemplateMarketLifecycle` needs `REDEVEN_OFFICIAL_TEMPLATE_TEST=1`, `REDEVEN_OFFICIAL_TEMPLATE_EVIDENCE`, Docker, frozen UI and owned cleanup. Require `REDEVEN_OFFICIAL_TEMPLATE_NATIVE=1` beyond preparation. Desktop needs painted pixels.

`check-template-source-acquisition.mjs` exports four pinned anonymous snapshots (`REDEVEN_OFFICIAL_TEMPLATE_DESKTOP_SNAPSHOTS`) after REST 403/quota repair. Qualify deployment separately with `check-template-deployment.mjs`, `REDEVEN_TEMPLATE_DEPLOYMENT_KIND` and Compose `REDEVEN_TEMPLATE_MARKET_IMAGE`. Missing community `xdg-user-dir` blocks automatic workspace only. Credentialed model unqualified. Drawer and adoption tests cover errors, single receipts and personal exclusion.
