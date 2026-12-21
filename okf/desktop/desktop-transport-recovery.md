---
type: Desktop Contract
title: Desktop transport recovery and model-source sessions
tags: [desktop, runtime, transport, recovery]
lifecycle: contract
reviewed_at: "2026-11-06"
---
# Summary

A bridge generation binds one Environment session. Published source acquisition waits for transport. Repeated retryable errors on a ready bridge trigger one bounded SSH check per protocol attempt. Never replay or restart Runtime. Scope recovery IPC to current session.

# Contract

## Transport recovery
### Recovery presentation
First load and terminal failure use unboxed status. After admission overlay recoverable loss with expandable diagnostics/actions. Keep workspace, layout and draft focus. Restore interaction on protocol and secure-session recovery, revoke on auth loss or terminal failure.

Reserve space for optional art. Offer recovery after 30 s stalled loading. Local artifact fetch includes body, cancellation, upstream retry classification and 15 s deadline. Block credential acquisition while paused/failed.

Publish immutable monotonic `generation`/`revision` snapshots with phase (`waiting`, `connecting`, `paused`, `ready`, `failed`), completed attempts, optional SSH generation, known retry/recovery times, failure and actions. Lifecycle changes cancel matching Opens.

## Model-source sessions
- `DesktopSessionContextSnapshot.target_route` follows declared `local_host`/`remote_desktop` for Local. SSH, Gateway and External Local UI use `remote_desktop`.
- Desktop and Env App display Runtime compaction via canonical timeline/read state only.
- One Responses manager survives reconnects. Idempotent `ai.thread.transport.release` frees memory. Floret owns deletion. Require `redeven-desktop-model-source-rpc-v9`.

# Boundaries

After terminal failure keep diagnostics/navigation only until fresh Open.

Restart transfers only bounded user state from this window. Clear storage on private-origin change. Flush workspace and persist plugin composer/comment cache and draft route before confirming restore. Reauthorize drafts. Query/fragment navigation requires matching entry origin/path, other parameters, root webContents, main frame and document generation. It grants no IPC.

Welcome Redi/Tessiven share compatibility and AI readiness. Discard stale initialization during preparation, retaining parent `ComposerDraftStore`. Plugin workers/sandboxes use published ReDevPlugin brokers and registered adapters without Runtime control access.

# Evidence

- `redeven:desktop/src/main/nativeLocalTransportRecovery.test.ts:1` - Tests.
- `redeven:desktop/src/main/localUIURL.ts:44` - Source.
- `redeven:desktop/src/main/runtimeOpenContinuity.test.ts` - Bridge-first Open without lifecycle changes on network/auth failure.
