---
type: Architecture Contract
title: Container resource capability, console and usage facts
tags: [architecture, containers, docker, podman]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Native resource services own endpoint-bound execution, admission and reconciliation; the console presents typed authorized facts and drafts. Disk usage never authorizes cleanup or overrides the reference preflight. [Runtime execution](containers-operation-observation.md#engine-execution) owns discovery, endpoint binding, typed CLI reads and normalization; [volume usage](#volume-observations) owns reference completeness and independent usage reads.

# Contract

## Authority
- Strictly decode mutations and reject unknown fields. Keep uncertain outcomes explicit. Server gates `/_redeven_proxy/api/container-resources` and `container-resource-operations`; disabled controls are only presentation.
- Renderer cannot construct argv, skip admission or mutate managed resources. DTOs expose typed redacted facts, excluding environment/label values, credentials, sockets/certificates, remote URLs and Compose paths. Terminal sessions retain Write/Execute checks.
- [Console](#console) projects established targets/capabilities. Direct engine reachability proves resource readiness; host-service management state cannot replace that probe.

## Console

Persist only view/key per `redeven.containers` instance. Existing actions bind exact source despite duplicate names; creation uses sole compatible engine or asks Docker/Podman. One refresh/Operations header; Workbench no duplicate title. [Operations](containers-operation-observation.md#operation-ownership) owns progress/errors.

Compose accepts 1–8 ordered absolute YAML paths, optional absolute env file and up to 16 profiles as arrays; no retired directory-only route. `ContainerRunDraft`/serializer feeds preflight/hash/admission. Never persist env/host paths in UI state; retain draft through review until success or explicit close.

Sort desktop tables, reduce narrow columns, use mobile cards/full-screen detail. Show engine diagnosis instead of stale inventory. Separate actions/search and counted filters, distinct columns control; compact touch toolbar. Managed rows link Web Service, empty filters can clear. Floe owns menus/dialog/focus. Match skeleton geometry; animate only direct feedback/new details, respecting reduced motion.

Key details by endpoint resource, not result object. Same-owner refresh retains confirmed detail, log input/focus/scroll and subscriptions, then rereads once. Transient failure offers Retry; auth/owner change clears. Enter/Space on row focuses Back, nested actions own keys; return restores source and scroll. Clear search restores focus. Keep log toolbar at content height and viewer fills remaining space, even empty.

## Volume observations
References include stopped containers; sizes report occupied bytes, never capacity. Failed size reads retain inventory with unavailable metrics. Same-owner refresh retains confirmed size values and sort order while the next measurement is pending, with busy cells; completed measurements replace them, and owner changes clear them.

### Reference completeness
Volume inventory and detail return `referenced_containers`, `used_by`, and `references_complete`. The native console renders incomplete observations as Unknown and excludes them from both In use and Unused filters. A partial Used by view may show known references together with an incomplete-inspection notice.

### Disk usage
`GET /container-resources/volume-disk-usage` is an independent, Read-only, no-store observation. Unexpected layouts fail visibly instead of being interpreted as an empty measurement.

# Boundaries

`containerengine` owns execution/redaction; `containerresource` owns admission, locks, cancellation, events and reconciliation; Web Services owns its resources. ReDevPlugin has no Containers adapter/package/client/UI role. Host administrators own engine installation and OS access.

Floe owns reusable pickers/controls/icons. Redeven owns filesystem adaptation, product state/copy/placement/navigation; `containerresource` alone owns mutation/reconciliation.

Volume usage is an observation, not a capacity, quota, free-space, billing, or cleanup contract. Redeven does not infer safety from an unavailable size or an incomplete reference scan, and it does not bypass the authoritative mutation preflight when deleting a volume.

# Evidence

- `redeven:internal/containerengine/container_exec.go` - Source.

- `redeven:internal/envapp/ui_src/src/ui/pages/EnvContainersPage.test.tsx` - Endpoint, permission, operation and volume-observation tests.
- `redeven:internal/envapp/ui_src/src/ui/pages/EnvContainersPage.browser.test.tsx` - Published UI primitives, responsive theme/locale geometry, skeleton continuity, keyboard/focus, detail refresh and live-observation acceptance.
