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

Use same release tag, signed checksums, compatible protocol, manifest and readback. Validate natively on Linux amd64/arm64. Install verified archive in fresh immutable directory independent of compiler, Desktop and Runtime. No registry image or Windows/macOS service.

`build_center.sh <new-directory> [version]` uses pinned public tools. Require tagged native validation in production. `serve` needs state, origin, TLS, assets, socket/user and bind. Verify both peer UIDs before credentials. Center terminates TLS for portal, Env and children. Distrust forwarded headers.

Follow `DEPLOYMENT.md`. With systemd use root-owned binaries, distinct nonlogin users, shared socket group and 0700 state. Deny connector config/state. Center starts both. Restrict management to Center/root. Compose uses read-only roots, dropped caps, UIDs 10001/10002, shared socket and Center-only TLS/state mounts. Preserve volumes. Verify `CENTER_ORIGIN` DNS/SAN (default 8443).

## Recovery
Check HTTPS/healthz before setup, password, TOTP and recovery. Verify Gateway fingerprint, access-only route and Env origin before Runtime owner applies descriptor. Factors are independent. Direct bookmarks bypass relay.

Stop and back up key, DB and sidecars with ownership/modes before replacement. Restore compatible binary at same origin. Restart invalidates devices while preserving workspaces. Never copy partial live state or delete keys for setup. Recover factors normally or stopped via `recover --offline --origin`. Route-key rotation closes that route pending fresh descriptor. Restart for TLS renewal. No master-key re-encryption or origin mutation API.

## Qualification

For owner/socket constraints use short private `REDEVEN_CENTER_TEST_DIR` with trusted ancestors for `environmentcenter` fixtures only. `check_center.sh` / `REDEVEN_CENTER_BROWSER=1 TestCenterBrowserQualification` requires `floeterm_native`, trusted TLS, Gateway, Runtime and real browser. Distinguish WebKit from Safari. Own `EXTERNAL_FIXTURE` remote state.

Require 100 signed members (10 tabs, 90 offline). `CONNECTOR_BIN` tests worker restart. `SOAK_SECONDS=28800` requires eight actual hours of terminal/Flower/file round trips without paid inference. Separate heap, RSS and browser memory. `check_center_deployment.mjs` and Linux runner verify packaging, TLS/peer denial, recovery and nonroot systemd/container execution. Clean owned units/state/credentials.

# Boundaries

Provision DNS, certificates and Runtime separately. Requalify changed source. Keep private run identities and failures. October 28 udesk26 Chrome passed display/input/disconnect/manual text. Backend clipboard/audio unavailable. DPMS/Safari unqualified.

# Evidence

[Browser runner](../../scripts/check_center_browser.mjs) exposes `REDEVEN_CENTER_` options. Measure password cooldown after five failures, denied/granted clipboard and keyboard effects, frozen asset hashes, multipart bytes/idempotency and native picker cancel/save/permission loss beyond filechooser or mode simulation. Recover exact session/command or thread/run/reply once. On separate device require 20 Chrome child handoffs with same cookie/resource, Env API denial, logout revocation and no growth. Scope results to completed lanes.
