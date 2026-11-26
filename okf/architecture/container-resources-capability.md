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

Persist only per-instance view/key in `redeven.containers`. Bind existing actions by source, not name; create uses sole compatible engine or asks Docker/Podman. [Operations](containers-operation-observation.md#operation-ownership) owns outcomes. Compose accepts 1–8 ordered absolute YAML paths, optional absolute env file and ≤16 profiles, not directory-only. One `ContainerRunDraft` serializer feeds preflight/hash/admission. Retain draft through review without persisting env/paths.

Show diagnosis instead of stale inventory. Managed rows link Web Services. Adapt table to mobile cards/detail, retaining search, selection and accessible Back. Key detail by endpoint/resource. Same-owner refresh retains confirmed detail, log focus/scroll and subscriptions, then rereads once. Offer local Retry on transient failure; changed auth/owner clears. Nested actions own keys; return restores row focus/scroll.

## Volume observations
References include stopped containers; sizes report occupied bytes, never capacity. Failed size reads retain inventory with unavailable metrics. Same-owner refresh retains confirmed size values and sort order while the next measurement is pending, with busy cells; completed measurements replace them, and owner changes clear them.

### Reference completeness
Volume inventory and detail return `referenced_containers`, `used_by`, and `references_complete`. The native console renders incomplete observations as Unknown and excludes them from both In use and Unused filters. A partial Used by view may show known references together with an incomplete-inspection notice.

### Disk usage
`GET /container-resources/volume-disk-usage` is an independent, Read-only, no-store observation. Unexpected layouts fail visibly instead of being interpreted as an empty measurement.

# Boundaries

`containerengine` executes/redacts; `containerresource` admits, locks, cancels and reconciles; Web Services owns managed resources. No ReDevPlugin Containers adapter. Admins own engine installation/OS access. Floe supplies controls; Redeven adapts filesystem, product state and navigation. Volume bytes are not quota, capacity or deletion authority. Incomplete references or missing size never bypass mutation preflight.

# Evidence

- `redeven:internal/containerengine/container_exec.go` - Source.

- `redeven:internal/envapp/ui_src/src/ui/pages/EnvContainersPage.test.tsx` - Endpoint, permission, operation and volume-observation tests.
- `redeven:internal/envapp/ui_src/src/ui/pages/EnvContainersPage.browser.test.tsx` - Published UI primitives, responsive theme/locale geometry, skeleton continuity, keyboard/focus, detail refresh and live-observation acceptance.
