---
type: Architecture Contract
title: Container resource capability, console and usage facts
tags: [architecture, containers, docker, podman]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Native services authorize endpoint effects. [Runtime](containers-operation-observation.md#engine-execution) owns discovery, binding and CLI reads. [Volumes](#volume-observations) report references and size independently. Probe readiness independently of management.

# Contract

## Authority

Gate `/_redeven_proxy/api/container-resources` and `container-resource-operations` server-side. Reject unknown mutation fields, renderer argv, bypasses and managed edits. Report uncertainty. Redact env/label values, credentials, sockets, certificates, remote URLs and Compose paths. Terminal requires Write/Execute. [Console](#console) uses existing capabilities.

## Console

Store only instance view/key in `redeven.containers`. Bind by source. Select sole compatible engine or ask Docker/Podman. [Operations](containers-operation-observation.md#operation-ownership) owns outcomes. Compose takes 1–8 ordered absolute YAML paths, optional absolute env file and ≤16 profiles. Serialize `ContainerRunDraft` identically through preflight, hash and admission. Retain through review only.

Replace stale lists with diagnosis. Link managed rows to Web Services. Mobile keeps search, selection and accessible Back. Key detail by endpoint/resource. Same-owner refresh preserves confirmed detail, subscriptions and log focus/scroll through one reread. Offer Retry on transient failure. Clear on auth/owner change. Nested actions own keys. Restore row focus/scroll.

## Volume observations

Count stopped references. Show occupied bytes. Keep inventory on size failure, marking sizes unavailable. Retain confirmed sizes and sort while measuring. Clear on owner change.

### Reference completeness

List/detail return `referenced_containers`, `used_by` and `references_complete`. Mark partial results incomplete. Classify incomplete as Unknown outside In use/Unused.

### Disk usage

Independent Read-only `GET /container-resources/volume-disk-usage` uses no-store. Report unexpected layouts.

# Boundaries

`containerengine` executes/redacts. `containerresource` admits, locks, cancels and reconciles. Web Services owns managed resources. Admins install and grant OS access. Use Floe controls, files and navigation without ReDevPlugin. Usage implies no quota, capacity or deletion rights. Always preflight.

# Evidence

- `redeven:internal/containerengine/container_exec.go` - Execution.
- `redeven:internal/envapp/ui_src/src/ui/pages/EnvContainersPage.test.tsx` - Access and volumes.
- `redeven:internal/envapp/ui_src/src/ui/pages/EnvContainersPage.browser.test.tsx` - Layout and live refresh.
