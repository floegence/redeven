---
type: Desktop Contract
title: Desktop Runtime coordination and readiness
tags: [desktop, runtime, lifecycle, coordination, process, inventory, wsl]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

One target-bound coordinator admits managed Local, WSL, SSH and container lifecycle work. The current binary supplies temporary exact inventory and best-effort stop. Builds, downloads, archive preparation, upload and extraction belong to package progress, never process discovery.

# Contract

## Process lifecycle
### Ownership
Keys combine host authority, exact container engine/id and normalized Runtime root. Native Local keys use the actual canonical state directory, resolving symlinks without equating parent and child. [Scoped Runtime operations](../ai/tessiven-runtime-operations.md#runtime-operations) recheck source/target authority before this coordinator admits a handoff.

### Execution

Start reuses verified healthy Runtime; Stop succeeds if absent and verifies termination. Restart stops observed process, starts installed binary and verifies readiness. Update verifies package first, then starts even a stopped Runtime. Refresh observes only; [reinstall](desktop-reinstall-operations.md) owns recovery. Desktop exit/update retires WSL bridges without stopping Runtime.

Native Local logs survive Desktop under private per-launch `diagnostics/desktop-runtime`; startup reports use separate temporary handshakes. Cleanup removes only handshakes; log reads use diagnostics.

### Actions

Direct targets retain lifecycle and Provider actions in every diagnosis. Disable conflicts with the active operation named. Access-only offers Open/Connect/refresh without management fallback.

## Readiness
### Direct readiness

Native Local: macOS/Linux; Windows uses registered WSL. Listener without final status remains pending until deadline. Desktop update warns of Local Runtime/session interruption; Later does nothing. Observe WSL/SSH/container only via saved channel. A pending refresh retains diagnosis/age but withdraws live Presence. Main keeps credential-free `observed_runtime_control_status` until probe failure/config change. Unknown, unauthenticated or missing control never proves stopped or grants action; only current compatible Presence does. Refresh shows real failure, nested recovery names its operation, stderr stays disclosed. Gateway failure is route-local.

### Access and Flower

[Verified access](desktop-environment-access.md) owns association/defaults. Directory presence, membership and application probe are distinct; no automatic route change/recovery. [Flower access](../../desktop/src/shared/runtimeFlowerAccess.ts) checks protocol/epoch for commands, subscriptions, frames and attachments, not Desktop restart. Welcome needs openable compatible Runtime and AI ready/degraded; transitional preparation offers return, otherwise no admission.

## Bridge boundary
- [Process lifecycle](#process-lifecycle) owns coordination and exact-target actions; [readiness](#readiness) owns compatible admission.
- [SSH](desktop-ssh-runtime-operations.md), [WSL](desktop-wsl-runtime-operations.md) and [reinstall](desktop-reinstall-operations.md) define direct execution. [Transport recovery](desktop-transport-recovery.md#transport-recovery) owns bridge generations and disposal.
- [Session/model source](desktop-transport-recovery.md#model-source-sessions) owns target routes, model-process lifetime and session invalidation. Private bridge tokens never move between partitions or attach to public origins.

# Boundaries

Runtime owns business services and proxy sessions. User-supplied systemd, Docker or Kubernetes supervision is outside Desktop coordination.

Only Desktop chooses managed Runtime recovery. Optional platform display fields cannot change readiness or compatibility admission.

Runtime control is Desktop coordination, not a general network API or plugin grant. [ReDevPlugin](../architecture/redevplugin-boundary.md) retains its separate execution and capability boundary.

# Evidence

- `redeven:desktop/src/main/runtimeLifecycleCoordinator.ts:1` - Source.
