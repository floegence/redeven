---
type: Desktop Contract
title: Desktop transport recovery and model-source sessions
tags: [desktop, runtime, transport, recovery]
lifecycle: contract
reviewed_at: "2026-11-06"
---
# Summary

Each bridge generation binds one Environment session. During published source acquisition the coordinator waits for transport readiness. Repeated retryable transport errors on a ready bridge trigger bounded SSH verification once per protocol attempt, without Runtime restart or replay.

# Contract

## Transport recovery
### Recovery presentation
Use full unboxed status for first load or terminal failure. After admission show recoverable loss out of flow with expandable diagnostics/actions, preserving workspace visibility, layout and draft focus. Restore immediately on protocol and secure-session recovery. Auth loss or terminal failure revokes interaction.

Load optional art separately in reserved space. Show recovery after 30 s stalled loading. Local artifact fetch including body respects cancellation, upstream retry classification and a 15 s deadline. Paused/failed state blocks credential acquisition.

Publish immutable snapshots with monotonic `generation`/`revision`, phase (`waiting`, `connecting`, `paused`, `ready`, `failed`), attempts completed, optional SSH generation, known retry/recovery times, structured failure and allowed actions. Cancel matching Opens on lifecycle change to fence late responses.

## Model-source sessions
- Every `DesktopSessionContextSnapshot` carries `target_route`: Local publishes declared `local_host`/`remote_desktop`; SSH, Gateway and External Local UI publish `remote_desktop`.
- Compaction is a Runtime thread action. Desktop and Env App share canonical timeline/read-state updates rather than inventing transcript messages.
- One Responses transport manager survives control reconnects. Idempotent `ai.thread.transport.release` frees memory only. Floret owns canonical deletion. Require exact `redeven-desktop-model-source-rpc-v8` frames.

# Boundaries

Recovery IPC belongs to the current session. Terminal failure may leave diagnostics/navigation open. Runtime surfaces require explicit fresh Open.

Restart transfers bounded user-authored state from this window to its fresh session. Exclude ports, tokens, other snapshots, Runtime handles and launcher operations. Private-origin replacement clears storage. Flush the active workspace, capture plugin composer/comment cache and draft route, then persist before acknowledging restore. Capture or write failure precludes success. Opening restored drafts requires fresh server authority.

Allow draft query/fragment navigation only with exact entry origin/path, other parameters, root webContents, main frame and document generation. Navigation grants no IPC rights.

Welcome Flower/Tessiven share compatibility and AI readiness. Preparation disposes stale initialization and retains parent `ComposerDraftStore` drafts. Plugin workers/sandboxes use published ReDevPlugin brokers and registered adapters without runtime-control endpoint or token.

# Evidence

- `redeven:desktop/src/main/nativeLocalTransportRecovery.test.ts:1` - Tests.
- `redeven:desktop/src/main/localUIURL.ts:44` - Source.

- `redeven:desktop/src/main/runtimeOpenContinuity.test.ts` - Executes the production Open boundary: bridge-first dialing and no network/auth-triggered lifecycle mutation.
