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

- Upstream owns ensure/stop/uninstall and migrations. Preserve uncertain/future ownership unchanged. Separate service readiness, Runtime admission and capture. Missing scanout preserves admitted policy.
- Forward allowlisted manager `media_state` only in `preparing_media`. Verification, install, validation and packaging stay indeterminate until ready.
- Show SSH startup, inspection, service packaging, Runtime preparation, per-file upload, desktop preparation, service changes and Runtime verification. Throttle measured Runtime download and SSH upload bytes. Allowlist file identities and direction. Show percentages only for known totals, never estimate time.
- One SSH batch checks service, graphics worker, license and Runtime against trusted SHA-256. SSH owner caches these four read-only files at `$HOME/.cache/redeven/desktop-transfer-v1` with atomic replacement. Rehash private staged copies. Upload only missing, changed, corrupt or unsafe entries. Reject linked/untrusted cache directories. Bound inspection and publication to 30 seconds each with cancellation. Show inspection without invented byte metrics.
- Cache hits still require manager ownership/integrity checks, admin approval, Runtime admission, challenge/commit and rollback. Clean staging. Fixed names prevent version accumulation.
- Kernel-authenticated root manager owns maintenance. Confirm unknown legacy attachment counts. Bound cleanup independently. Disconnect cannot prove rollback.
- Preserve redacted Linux login failure codes through Runtime and launcher. Guide host action and refresh for `LOGIN_SESSION_STALE_RUNTIME` after OS update and changed, missing or ambiguous compositor, seat or TTY identities. Keep unsupported desktops distinct. No Portal fallback or connection without capture and input authority.
- [Launcher](remote-desktop-launcher.md) shows one operation. Check operation/challenge IDs for stale replies. Input, takeover, routing and local Portal/macOS keep their owners.

# Boundaries

Use published contracts and deployment, transport, API and locale tests. Historical service migration 2→3 evidence neither pins dependencies nor proves Runtime admission.

# Evidence

- `desktop/src/main/remoteDesktopDeployment.ts` and `remoteDesktopDeployment.test.ts`: credentials, consent, proof, cleanup and cancellation.
- `desktop/src/shared/remoteDesktopDeployment.ts` and `internal/envapp/ui_src/src/ui/pages/RemoteDesktopPanel.tsx`: progress contract/presentation.
- `desktop/src/main/remoteDesktopTransferCache.ts` and `desktop/tests/remoteDesktopTransferCache.linux.test.mjs` cover staging, corruption and atomicity. Nov 5 isolated Node 26 Linux cache verification took 1.67–1.80 s for four fixtures (256 MiB), excluding upload, SSH and actual hosts. Git retains runs.
- `desktop/src/main/sshTransportManager.ts`: explicit PTY and sensitive streams.
