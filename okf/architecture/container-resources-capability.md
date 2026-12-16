---
type: Architecture Contract
title: Container resource capability, console and usage facts
tags: [architecture, containers, docker, podman]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Native services admit and reconcile endpoint-bound effects. Console shows typed facts and drafts. [Runtime](containers-operation-observation.md#engine-execution) owns discovery, binding and normalized CLI reads. [Volume observations](#volume-observations) separate references from size.

# Contract

## Authority
- Gate `/_redeven_proxy/api/container-resources` and `container-resource-operations` server-side. Reject unknown mutation fields. Report uncertainty.
- Never accept renderer argv, admission bypass or edits to managed resources. Redact environment/label values, credentials, sockets, certificates, remote URLs and Compose paths. Terminal requires Write/Execute.
- [Console](#console) uses established capabilities. Probe engine directly for readiness regardless of management state.

## Console

Persist only instance view/key in `redeven.containers`. Bind by source. Create picks sole compatible engine or asks Docker/Podman. [Operations](containers-operation-observation.md#operation-ownership) owns outcomes. Compose requires 1–8 ordered absolute YAML paths, optional absolute env file and ≤16 profiles. Serialize `ContainerRunDraft` identically for preflight, hash and admission. Retain through review only.

Replace stale inventory with diagnosis. Link managed rows to Web Services. Mobile cards retain search, selection and accessible Back. Key detail by endpoint/resource. Same-owner refresh keeps confirmed detail, log focus/scroll and subscriptions through one reread. Offer local Retry on transient failure. Clear on auth/owner change. Nested actions own keys. Restore row focus/scroll on return.

## Volume observations
Count stopped references. Show occupied bytes. Failure leaves inventory with unavailable sizes. Keep confirmed sizes and sort with busy cells until remeasured. Clear on owner change.

### Reference completeness
Return `referenced_containers`, `used_by` and `references_complete` in inventory/detail. Show incomplete as Unknown outside In use/Unused filters. Mark known partial references incomplete.

### Disk usage
`GET /container-resources/volume-disk-usage` is independent, Read-only and no-store. Reject unexpected layouts visibly.

# Boundaries

`containerengine` executes/redacts. `containerresource` admits, locks, cancels and reconciles. Web Services owns managed resources. Admins install engines and grant OS access. Redeven adapts Floe controls, files and navigation without ReDevPlugin. Usage never establishes quota, capacity or deletion rights. Always preflight, even with incomplete data.

# Evidence

- `redeven:internal/containerengine/container_exec.go` - Source.

- `redeven:internal/envapp/ui_src/src/ui/pages/EnvContainersPage.test.tsx` - Endpoint, permission, operation and volume tests.
- `redeven:internal/envapp/ui_src/src/ui/pages/EnvContainersPage.browser.test.tsx` - Floe, themes/locales, responsive geometry, loading, focus and live refresh.
