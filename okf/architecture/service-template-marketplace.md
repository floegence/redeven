---
type: Runtime Contract
title: Service template marketplace discovery and acquisition
tags: [architecture, templates, marketplace, acquisition, desktop]
lifecycle: contract
reviewed_at: "2026-11-09"
---
# Summary

Market discovery is passive evidence; deployment authorizes execution. Product acquires immutable originals through published Desktop/Runtime APIs, verifies selected source/modes and retains last-good catalog on refresh failure. Statistics track first successful adoption without changing installed services or introducing another template format/registry.

# Contract

## Discovery and authority

The existing market Worker discovers `redeven-service-template` topics; SDK reads root or direct `templates/<name>`. Changed default-branch bytes require higher revision. Failed observation is not confirmed unavailability. Reserved Desktop capability requires every original byte and mode to match the official manifest; reopen verifies digest, new privileged definitions require upstream release.

Catalog GET requires read; discovery/explicit POST refresh requires full permission. Validate ordered generation, identity, redirects, regressions and all pages before atomic replacement. Fence by Environment. Official and community sources share pinned review. Embedded originals serve legacy instances/exact runtime-profile authority only.

## Acquisition and deployment

Deploy opens configuration on an owner-scoped 15-minute review. Request repository/ref/path only; pin resolved numeric ID, commit and directory digest in expected/snapshot.source. Runtime verifies transferred originals. Published 0.8.2 anonymous exact-commit codeload checks metadata, bytes and modes without REST quota. Reject size/path/collision/LFS/unsupported inputs; no extraction, moving ref or fallback. Credentialed/unpinned requests use API-only, request-scoped credentials without redirects.

Disclose source, digest, execution and notices before final consent. Browsing/preparation commits nothing. Keep draft, release and exact identity across expired/rejected review; cancel/Environment change fences pending reads. Block conflicting active instance or pending request. [Install admission](managed-web-services.md#install-admission) commits acceptance and receipt; reconcile unknown without replay.

## Browsing and identity

Filter provenance and published Host/Container/Compose types, not name-derived classes. An exact active template ID, even stopped, drives Open; copies/detached services never mark originals. SDK numeric repository/document namespace owns identity. Default workspace is `<StateDir>/apps/managed-web-services/instances/<service ID>/workspace`; preserve explicit external and saved paths. Check family uniqueness at preflight and admission.

Match normalized search terms across localized metadata, source, path and release; compute facet counts after source/search, before type. Refresh retains query, category and requested identity even on empty results. Save/import opens cleared My templates. Keep Deploy reachable; [continuity](../ui/page-loading-continuity.md) owns feedback.

## Adoption and ranking

Registry schema 9 records first successful original install/retry with terminal operation. Exclude failures, cancellations, interruptions, updates and personal copies; uninstall retains evidence. Use existing [statistics outbox](plugin-market-consumption.md#adoption-statistics). Rank both provenance classes by 30-day/total popularity, update or name. Passive updates keep positions; explicit sort/filter/refresh or new Environment reranks. Disclose coverage; personal library unaffected.

# Boundaries

Upstream owns acquisition/parser/compatibility/bytes; host owns authorization/UI/lifecycle. Editor writes spec7,not v6 despite old readers. [Publication](managed-web-service-templates.md) owns formats.

# Evidence

Template registry/managedwebservice tests check cache, pins and atomicity. Native `TestOfficialTemplateMarketLifecycle` requires `REDEVEN_OFFICIAL_TEMPLATE_TEST=1`, `REDEVEN_OFFICIAL_TEMPLATE_NATIVE=1`, `REDEVEN_OFFICIAL_TEMPLATE_EVIDENCE`, Docker, frozen UI and owned cleanup; without native flag it only prepares. Desktop requires painted pixels.

`check-template-source-acquisition.mjs` exports four pinned anonymous snapshots (`REDEVEN_OFFICIAL_TEMPLATE_DESKTOP_SNAPSHOTS`) after repairing REST 403/quota-zero. Download is not deployment. `check-template-deployment.mjs` selects `REDEVEN_TEMPLATE_DEPLOYMENT_KIND`; Compose requires `REDEVEN_TEMPLATE_MARKET_IMAGE`. Community `xdg-user-dir` absence still blocks automatic workspace; manual works, credentialed model unqualified. Drawer regressions retain failures/actionability; adoption tests check one receipt and personal exclusion. Git retains runs.
