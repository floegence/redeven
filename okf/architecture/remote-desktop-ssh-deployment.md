---
type: Security Contract
title: Administrator-authorized remote desktop deployment over SSH
tags: [desktop, ssh, authorization, runtime, security]
lifecycle: contract
reviewed_at: "2026-11-05"
---
# Summary

Desktop owns SSH authorization/UI lifetime, Floe Native Apps privileged preparation and Runtime service authorization/audit. Only the owning root/main frame of an RWX-authorized SSH environment uses typed deployment IPC. Sensitive admin streams retain no stdout/stderr diagnostics.

# Contract

- Upstream owns ensure/stop/uninstall and migration. Preserve uncertain/future ownership. Separate service readiness, Runtime admission and capture. Missing scanout preserves policy.
- Show SSH startup, inspection, packaging, Runtime preparation, per-file upload, desktop preparation, service changes and Runtime verification. Forward allowlisted `media_state` only in `preparing_media`. Throttle measured Runtime download and SSH upload bytes by approved file/direction. Percentages require known totals. No ETA or estimated progress during validation.
- Batch-check service, graphics worker, license and Runtime by trusted SHA-256. Cache read-only at `$HOME/.cache/redeven/desktop-transfer-v1` under SSH owner with fixed names and atomic replacement. Reject linked/untrusted directories. Rehash private staged copies. Upload missing, changed, corrupt or unsafe files only. Bound cancellable inspection and publication to 30s each.
- Cache hits retain ownership/integrity checks, admin challenge/approval, Runtime admission, commit, rollback and staging cleanup. Kernel-authenticated root manager owns maintenance. Confirm unknown legacy attachment counts. Bound cleanup separately. Disconnect proves no rollback.
- Preserve redacted Linux login codes. For `LOGIN_SESSION_STALE_RUNTIME` after OS update or compositor/seat/TTY identity drift, guide host recovery and refresh. Distinguish unsupported desktops. Require capture and input authority without Portal fallback.
- [Launcher](remote-desktop-launcher.md) checks operation/challenge IDs. Input, takeover, routing and local Portal/macOS retain separate owners.

# Boundaries

Historical service migration 2→3 evidence proves neither dependency pins nor Runtime admission.

# Evidence

- `desktop/src/main/remoteDesktopDeployment.ts` and `remoteDesktopDeployment.test.ts` cover credentials, consent, proof, cleanup and cancellation.
- `desktop/src/shared/remoteDesktopDeployment.ts` and `internal/envapp/ui_src/src/ui/pages/RemoteDesktopPanel.tsx` define progress.
- `desktop/src/main/remoteDesktopTransferCache.ts` and `desktop/tests/remoteDesktopTransferCache.linux.test.mjs` cover staging, corruption and atomicity. Nov 5 Node 26 Linux cache verification took 1.67–1.80 s for four fixtures (256 MiB), excluding transfer and hosts.
- `desktop/src/main/sshTransportManager.ts` handles explicit PTY and sensitive streams.
