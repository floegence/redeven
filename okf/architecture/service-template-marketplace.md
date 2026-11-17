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

Existing redeven-plugin-market Worker discovers redeven-service-template topics; published SDK finds root/direct templates/<name>. Default-branch updates require higher revision for changed bytes. Confirm unavailability but retain evidence on failed observation. Reserved desktop capabilities require every original byte/mode to match official manifest; immutable metadata retains upgrade authority, reopen verifies digest, new privileged definitions require upstream release.

GET /managed-web-service-templates/market-catalog requires read; opening discovery/explicit POST refresh requires full permission. Validate complete ordered generation/identity/presentation/redirects/regressions/pages before atomic replacement; environment identity fences replies. Official/community share verified pinned flow. Default all types; explicit Official/Community/My templates (accepted Git/user sources). Embedded originals serve only legacy instances/exact runtime-profile authority, not new discovery/deploy. Refresh cannot overwrite builtin/instance bindings or upgrade services.

## Acquisition and deployment

Deploy immediately opens configuration and acquires the shared owner-scoped15-minute immutable review, no extra Continue dialog. Disclose source/digest/execution/required notices for final authorization. Pin repository numeric ID/commit/directory digest; Runtime revalidates transferred originals. API source has repository/ref/path only; resolved fields belong in expected/snapshot.source.

Published0.8.2 anonymous pinned reads use exact-commit codeload without REST quota, checking repository/metadata/every byte/mode/digest. Upstream bounds/path/collision/LFS/unsupported rules fail closed: no extraction/retry/API fallback/moving ref. Credentialed/unpinned API reads use request-scoped API-only credentials/no redirects. Browsing/review/preparation saves no executable source or lifecycle effect.

Install atomically commits acceptance/binding/service/forward/receipt; unknown reconciles without replay. Source/preflight/prerequisite failure stays in drawer with Retry; active instance/pending request blocks submission. Expired retry retains exact identity/release/draft even after rejected submit. Cancel/environment change fences reads. Fixed busy buttons/error footer overlays avoid new rows; submit shows progress before receipt.

## Browsing and identity

Published types All/Host/Container/Docker Compose, no name-derived taxonomy. Exact active service template ID (including stopped) determines Open/submission; detached/personal copies never mark originals. SDK numeric repository/document namespace owns identity, no builtin aliases. New default workspace=<StateDir>/apps/managed-web-services/instances/<service ID>/workspace, resolved during installation review; explicit external and saved paths are retained. Preflight/final enforce competing-request family uniqueness.

Whitespace-term/width/case search spans localized names/descriptions,document/repository/path/default release; facets compose,counts use source/search before type. Reset empty results to full discovery; refresh including empty preserves query/category/exact requested identity and fences environment. Fixed refresh tooltip/live description follows [continuity](../ui/page-loading-continuity.md). Save/import opens cleared My templates. Separate navigation/actions/facets; wrap identities,clamp descriptions,scroll with Deploy reachable. Floe controls/badges/source filters maintain one ranked list. Cover four official entries without duplicates,imports/authorization/locales/320–1440px and legacy runtime capabilities.

## Adoption and ranking

Registry schema9 atomically appends first-success original install/retry_install evidence with terminal operation. Failure/cancel/interruption/update/personal copy excluded; uninstall retains evidence. Runtime outbox follows [statistics](plugin-market-consumption.md#adoption-statistics). Popular30days/total/updated/name sort both provenance classes. Passive updates retain row positions; explicit sort/filter/refresh/environment changes rerank,personal library unaffected. Fixed metadata/tooltips disclose sample/coverage.

# Boundaries

Upstream owns acquisition/parser/compatibility/bytes; host owns authorization/UI/lifecycle. Editor writes spec7,not v6 despite old readers. [Publication](managed-web-service-templates.md) owns formats.

# Evidence

Template market/registry/version and managedwebservice template_* tests cover cache/pins/atomicity. Explicit native lane: REDEVEN_OFFICIAL_TEMPLATE_TEST=1,REDEVEN_OFFICIAL_TEMPLATE_NATIVE=1,REDEVEN_OFFICIAL_TEMPLATE_EVIDENCE then `GOWORK=off go test ./internal/managedwebservice -run ^TestOfficialTemplateMarketLifecycle$ -timeout 60m -count=1 -v`; Docker/frozen UI/owned cleanup required. Without native flag it only prepares; token stays request-scoped,desktop needs decoded pixels.

check-template-source-acquisition.mjs uses unmocked Electron without token and exports four pinned snapshots via REDEVEN_OFFICIAL_TEMPLATE_DESKTOP_SNAPSHOTS for independent Runtime verification. It repaired anonymous REST403/quota-zero missed by older tests; download is no deploy proof. check-template-deployment.mjs selects REDEVEN_TEMPLATE_DEPLOYMENT_KIND and actual onboarding/workspace/open/reload/uninstall; Compose uses explicit pinned REDEVEN_TEMPLATE_MARKET_IMAGE. Community image's missing xdg-user-dir still breaks automatic initial workspace; manual works,credentialed model unqualified. Earlier happy paths missed unavailable-source silent closure; drawer/browser regressions now cover retry/expiry/authority. Market adoption tests/native acceptance cover one-time receipts/personal exclusion. Git retains full fixture histories.
