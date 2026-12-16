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

Worker discovers `redeven-service-template` topics. SDK reads root or direct `templates/<name>`. Changed default-branch bytes require revision increase. Failed probes leave availability uncertain. Desktop privilege requires exact official bytes and modes. Verify digest on reopen. New privileged definitions require upstream release.

GET needs read, discovery/POST refresh full permission. Validate generation order, identity, redirects, regressions and all pages before atomic Environment replacement. Pin both source classes. Reserve embedded originals for legacy instances and exact runtime-profile authority.

## Acquisition and deployment

Deploy configures a 15-minute owner review. Request repository/ref/path only. Pin numeric ID, commit and directory digest in expected/snapshot.source. Runtime verifies originals. Published 0.8.2 anonymous commit codeload verifies metadata, bytes and modes without REST quota. Reject size/path/collision/LFS/unsupported inputs. No extraction, moving ref or fallback. Credentialed/unpinned requests use API only, scoped credentials and no redirects.

Disclose source, digest, execution and notices before final consent. Browsing/preparation commits nothing. Keep draft, release and exact identity across expired/rejected review; cancel/Environment change fences pending reads. Block conflicting active instance or pending request. [Install admission](managed-web-services.md#install-admission) commits acceptance and receipt; reconcile unknown without replay.

## Browsing and identity

Filter by provenance and published Host/Container/Compose type. Open exact active template IDs even stopped. Copies and detached services never mark originals. Use SDK numeric repository/document identity. Default to `<StateDir>/apps/managed-web-services/instances/<service ID>/workspace`. Preserve saved/external paths. Check family uniqueness at preflight and admission.

Match normalized search terms across localized metadata, source, path and release; compute facet counts after source/search, before type. Refresh retains query, category and requested identity even on empty results. Save/import opens cleared My templates. Keep Deploy reachable; [continuity](../ui/page-loading-continuity.md) owns feedback.

## Adoption and ranking

Registry schema 9 records original install/retry success with terminal operation. Exclude failures, cancellation, interruption, updates and personal copies. Keep evidence after uninstall. Use [statistics outbox](plugin-market-consumption.md#adoption-statistics) and its stable 30-day/total, update and name rankings for both sources. Show coverage. Keep personal library independent.

# Boundaries

Upstream owns acquisition, parser, compatibility and bytes. Host owns authorization, UI and lifecycle. Write spec 7 despite v6 readers. [Publication](managed-web-service-templates.md) owns formats.

# Evidence

Template registry/managedwebservice tests check cache, pins and atomicity. Native `TestOfficialTemplateMarketLifecycle` requires `REDEVEN_OFFICIAL_TEMPLATE_TEST=1`, `REDEVEN_OFFICIAL_TEMPLATE_NATIVE=1`, `REDEVEN_OFFICIAL_TEMPLATE_EVIDENCE`, Docker, frozen UI and owned cleanup; without native flag it only prepares. Desktop requires painted pixels.

`check-template-source-acquisition.mjs` exports four pinned anonymous snapshots (`REDEVEN_OFFICIAL_TEMPLATE_DESKTOP_SNAPSHOTS`) after repairing REST 403/quota-zero. Download is not deployment. `check-template-deployment.mjs` selects `REDEVEN_TEMPLATE_DEPLOYMENT_KIND`; Compose requires `REDEVEN_TEMPLATE_MARKET_IMAGE`. Community `xdg-user-dir` absence still blocks automatic workspace; manual works, credentialed model unqualified. Drawer regressions retain failures/actionability; adoption tests check one receipt and personal exclusion. Git retains runs.
