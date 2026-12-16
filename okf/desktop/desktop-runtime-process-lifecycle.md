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
Key by host authority, exact container engine/ID and normalized root. Native Local resolves state directory symlinks while distinguishing descendants. [Scoped operations](../ai/tessiven-runtime-operations.md#runtime-operations) recheck both authorities before handoff.

### Execution

Start reuses verified healthy Runtime. Stop verifies absence. Restart stops observed process, launches installed binary and verifies readiness. Update verifies package then starts even stopped Runtime. Refresh only observes. [Reinstall](desktop-reinstall-operations.md) handles recovery. Desktop exit/update retires WSL bridges alone.

Read persistent private Native Local launch logs from `diagnostics/desktop-runtime`. Clean only temporary startup handshakes.

### Actions

Keep direct lifecycle/Provider actions across diagnoses. Disable conflicts naming active operation. Access-only offers Open/Connect/refresh alone.

## Readiness
### Direct readiness

Use Native Local on macOS/Linux, registered WSL on Windows. Probe WSL/SSH/container by saved channel only. Pending listeners await final status until deadline. Desktop update warns of Local interruption. Later takes no action.

Pending refresh keeps diagnosis/age but withdraws live Presence. Main retains credential-free `observed_runtime_control_status` until probe failure or config change. Only current compatible Presence authorizes action. Missing or unauthenticated control cannot establish exit. Show actual failure, named recovery and disclosed stderr. Scope Gateway failures to route.

### Access and Flower

[Verified access](desktop-environment-access.md) owns association/defaults. Separate directory presence, membership and application probe. Require explicit rerouting/recovery. [Flower access](../../desktop/src/shared/runtimeFlowerAccess.ts) checks protocol/epoch for commands, subscriptions, frames and attachments independently of Desktop restart. Welcome requires openable compatible Runtime and ready/degraded AI. Offer return during preparation.

## Bridge boundary
[Lifecycle](#process-lifecycle) and [readiness](#readiness) coordinate direct [SSH](desktop-ssh-runtime-operations.md), [WSL](desktop-wsl-runtime-operations.md) and [reinstall](desktop-reinstall-operations.md). [Recovery](desktop-transport-recovery.md#transport-recovery) owns bridge generations/disposal, [sessions](desktop-transport-recovery.md#model-source-sessions) routes, model lifetime and invalidation. Confine private tokens to their partition and private origins.

# Boundaries

Runtime owns services and proxy sessions. Desktop alone chooses managed recovery, independent of platform display fields or user supervisors. Keep control private and outside [plugin capabilities](../architecture/redevplugin-boundary.md).

# Evidence

- `redeven:desktop/src/main/runtimeLifecycleCoordinator.ts:1` - Source.
