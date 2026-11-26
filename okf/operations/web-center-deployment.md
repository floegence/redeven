---
type: Operations Contract
title: Deploy and qualify standalone Web Center
tags: [operations, deployment, web, qualification]
lifecycle: contract
reviewed_at: "2026-11-03"
---
# Summary

Center binary/UI deploy separately from Runtime/Desktop. Package contains binary/UI,two units,environment examples,Docker/Compose/.env,licenses,DEPLOYMENT.md and manifest. --version reads source/time without state. Reject dirty source and extra/missing/link/mismatched target/tag/digest; both targets share commit.

# Contract

## Release/install

Center shares release tag, not Runtime lifecycle. Require protocol compatibility, signed checksums, manifest, readback and native execution on Linux amd64/arm64. Install verified archive in a new immutable version directory; no compiler, Desktop or Runtime dependency. No registry image or Windows/macOS service. Runtime installer excludes Center.

`build_center.sh <new-directory> [version]` uses pinned/public tools; production needs tagged native validation. `serve` requires state, origin, TLS, assets, socket/user and bind. Verify both socket peer UIDs before credentials. Center terminates TLS for portal/Env/child origins; forwarded headers never prove trust.

Packaged `DEPLOYMENT.md` owns commands. systemd uses root-owned binaries, separate nonlogin users, shared socket group and 0700 state; connector cannot read config/state. Center starts both, management requires Center/root. Stop and back up before replacing. Compose uses read-only roots, dropped caps, UIDs 10001/10002 and shared socket; only Center mounts TLS/state. Valid DNS/SAN for `CENTER_ORIGIN` (default 8443); preserve volumes.

## Recovery
Verify HTTPS/healthz before owner setup and browser password/TOTP/recovery. Check Gateway fingerprint, access-only route and Env origin; the Runtime owner applies the descriptor. Factors are independent; direct bookmarks bypass relay. Back up key/DB/sidecars only while stopped, including modes/ownership; restore same origin/compatible binary. Restart invalidates devices, not workspaces. Never copy partial live state or delete keys to reopen setup. Factor loss uses recovery or stopped `recover --offline --origin`. Route-key rotation closes the exact route and requires a new current descriptor. TLS renewal restarts; no master-key re-encryption or origin mutation API.

## Qualification

If fixture volume cannot satisfy owner/socket checks, set `REDEVEN_CENTER_TEST_DIR` to short private path with trusted ancestors. Only `environmentcenter` test fixtures use it. `check_center.sh` / `REDEVEN_CENTER_BROWSER=1 TestCenterBrowserQualification` with `floeterm_native` requires real trusted TLS, Gateway, Runtime and browser. WebKit is not Safari. Use owned remote state for `EXTERNAL_FIXTURE`. Capacity: 100 signed members, 10 live tabs, 90 offline; `CONNECTOR_BIN` tests worker restart. `SOAK_SECONDS=28800` means eight actual hours of terminal/Flower/file round trips, no paid inference. Separate heap, RSS and browser memory. Incomplete runs do not pass. `check_center_deployment.mjs` and Linux runner verify packaging, TLS/peer denial, recovery and nonroot systemd/container operation. Clean owned units/state/credentials.

# Boundaries

Linux/trustedTLS required; installer provisions no DNS/cert/target Runtime. Changed source needs affected requalification. Procedures are not passes; private reports retain source/results/failures. October28 udesk26 Chrome verified display/input/disconnect, no backend clipboard/audio; manual text passed, DPMS/Safari unqualified.

# Evidence

[Browser runner](../../scripts/check_center_browser.mjs) enumerates the opt-in `REDEVEN_CENTER_` lanes. Measure real password cooldown after five failures, clipboard and keyboard effects under denial/grant, frozen asset hashes, multipart upload bytes/idempotency, and native picker cancel/save/permission failure. Browser filechooser automation or file modes do not establish OS cancel or permission revocation. Recovery must retain exact session/command or thread/run/reply without duplicate effects. Child reopen uses 20 Chrome handoffs on a separate device, same cookie/resource, verified Env API denial and logout revoke without growth. These lanes are not universal throughput, permission or soak claims.
