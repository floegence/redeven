---
type: Desktop Contract
title: Desktop Runtime coordination and readiness
tags: [desktop, runtime, lifecycle, coordination, process, inventory, wsl]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

One coordinator manages Local, WSL, SSH and container targets. Use current binary for temporary exact inventory and best-effort stop. Track build/download/archive/upload/extraction separately as package work. Runtime owns services and proxy sessions, Desktop owns recovery.

# Contract

## Process lifecycle
### Ownership
Key by host authority, container engine/ID and normalized root. Native Local resolves state symlinks but distinguishes descendants. [Scoped operations](../ai/tessiven-runtime-operations.md#runtime-operations) recheck both authorities before handoff.

### Execution

Start reuses healthy verified Runtime. Stop verifies absence. Restart stops observed process, launches installed binary and verifies readiness. Update verifies package and starts even stopped targets. Refresh only observes. Use [Reinstall](desktop-reinstall-operations.md) for recovery. Desktop exit/update retires only WSL bridges.

Keep private Native Local logs in `diagnostics/desktop-runtime`. Remove temporary startup handshakes only.

### Actions

Preserve direct lifecycle/Provider actions across diagnoses. Name blocking operations. Access-only offers Open, Connect and refresh.

## Readiness
### Direct readiness

Use Native Local on macOS/Linux, registered WSL on Windows. Probe WSL/SSH/containers via saved channel. Await listener status until deadline. Warn of Local interruption on Desktop update. Later does nothing.

Pending refresh preserves diagnosis/age but withdraws live Presence. Retain credential-free `observed_runtime_control_status` until probe failure or config change. Require current compatible Presence for action. Missing/unauthenticated control cannot prove exit. Show failure, recovery and stderr disclosure. Scope Gateway failures to route.

### Access and Redi

[Verified access](desktop-environment-access.md) separates directory, membership and application probe. Reroute and recover explicitly. [Redi](../../desktop/src/shared/runtimeFlowerAccess.ts) checks protocol/epoch for commands, subscriptions, frames and attachments across restarts. Welcome needs openable compatible Runtime and ready/degraded AI. Offer return during preparation.

## Bridge boundary
[Lifecycle](#process-lifecycle) and [readiness](#readiness) cover [SSH](desktop-ssh-runtime-operations.md), [WSL](desktop-wsl-runtime-operations.md) and [reinstall](desktop-reinstall-operations.md). See [bridge disposal](desktop-transport-recovery.md#transport-recovery) and [model sessions](desktop-transport-recovery.md#model-source-sessions). Confine tokens to private origins and partition.

# Boundaries

Ignore display fields and user supervisors in recovery decisions. Exclude control from [plugin capabilities](../architecture/redevplugin-boundary.md).

# Evidence

- `redeven:desktop/src/main/runtimeLifecycleCoordinator.ts:1` - Source.
