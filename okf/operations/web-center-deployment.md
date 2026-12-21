---
type: Operations Contract
title: Deploy and qualify standalone Web Center
tags: [operations, deployment, web, qualification]
lifecycle: contract
reviewed_at: "2026-11-03"
---
# Summary

Center ships separately with UI, two units, environment examples, Docker/Compose/.env, licenses, DEPLOYMENT.md and manifest. `--version` reports source/time without state. Reject dirty source, extras, omissions, links or target/tag/digest mismatch. Require one commit across targets.

# Contract

## Release/install

Run `build_center.sh <new-directory> [version]` with pinned public tools. Verify tag, signed checksums, protocol, manifest and readback. Require native tagged Linux amd64/arm64 validation. Extract into fresh immutable directory. No compiler, Desktop, Runtime, registry image or macOS/Windows service required.

Configure `serve` state, origin, TLS, assets, socket/user and bind per `DEPLOYMENT.md`. Check `CENTER_ORIGIN` DNS/SAN (8443 default). Center terminates portal/Env/child TLS. Ignore forwarded headers. Verify both peer UIDs before credentials. Limit management to Center/root and deny connector access to config/state.

- systemd uses root-owned binaries, distinct nonlogin users, shared socket group and 0700 state. Center starts both units.
- Compose uses read-only roots, dropped capabilities, UIDs 10001/10002, shared socket and Center-only TLS/state. Preserve volumes.

## Recovery

Check HTTPS/healthz before setup or factor recovery. Verify Gateway fingerprint, access-only route and Env origin before Runtime owner applies descriptor. Direct bookmarks bypass relay.

Stop before backing up key, DB and sidecars with ownership/modes. Restore compatible binary at same origin. Restart preserves workspaces but invalidates devices. Never copy partial live state or delete keys. Recover independent password/TOTP normally or stopped via `recover --offline --origin`. Route-key rotation closes route until fresh descriptor. Restart for TLS renewal. No master-key re-encryption or origin mutation API.

## Qualification

For owner/socket constraints reserve short private `REDEVEN_CENTER_TEST_DIR` with trusted ancestors for `environmentcenter` fixtures. `check_center.sh` / `REDEVEN_CENTER_BROWSER=1 TestCenterBrowserQualification` needs `floeterm_native`, trusted TLS, Gateway, Runtime and real browser. Separate Safari from WebKit. Own `EXTERNAL_FIXTURE` state.

Use 100 signed members (10 tabs, 90 offline). Test worker restart with `CONNECTOR_BIN`. `SOAK_SECONDS=28800` requires eight hours of terminal/Redi/file round trips without paid inference. Separate heap, RSS and browser memory. `check_center_deployment.mjs` and Linux runner test packaging, TLS/peer denial, recovery and nonroot systemd/container operation. Clean owned resources.

# Boundaries

Provision DNS, certificates and Runtime separately. Requalify changes and retain private failures/run IDs. October 28 udesk26 Chrome passed display/input/disconnect/manual text. No backend clipboard/audio or DPMS/Safari qualification.

# Evidence

[Browser](../../scripts/check_center_browser.mjs) `REDEVEN_CENTER_` checks cover cooldown after five failures, clipboard/keyboard permissions, frozen hashes, multipart bytes/idempotency and real picker cancel/save/permission loss. Recover exact session/command or thread/run/reply once. On another device require 20 Chrome child handoffs preserving cookie/resource, Env API denial, logout revocation and no growth.
