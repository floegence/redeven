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
Center shares the tag, not the Runtime lifecycle; protocol/capability decides compatibility. Formal Linux amd64/arm64 archives need signed checksums, manifests, public readback and native execution on both. Extract immutable verified bytes into a new version directory; no compiler, Desktop or Runtime required. macOS is development-only; no Windows/macOS service or registry image. The Runtime installer excludes Center.

`build_center.sh <new-directory> [version]` uses pinned toolchains and published dependencies; production requires the tag and native validation. `serve` requires state, origin, TLS, assets, connector socket/user and bind. Both socket peers validate UID before credentials. Center terminates TLS for the immutable portal/Env/child origin; TCP passthrough is allowed, forwarded headers grant no trust.

Packaged `DEPLOYMENT.md` owns commands. Systemd uses root-owned binaries, separate nonlogin Center/connector users, shared socket group, private state (0700) and no connector access to state/config. Starting Center starts both; owner commands require Center/root. Stop, back up and explicitly replace on upgrade. Compose uses read-only roots, dropped caps, Center 10001/connector 10002 and shared socket; only Center mounts state/TLS. Set `CENTER_ORIGIN` with valid DNS/SAN (default 8443), run setup and preserve volumes (`down -v` deletes data).

## Recovery
Verify HTTPS/healthz before owner setup and browser password/TOTP/recovery. Check Gateway fingerprint, access-only route and Env origin; the Runtime owner applies the descriptor. Factors are independent; direct bookmarks bypass relay. Back up key/DB/sidecars only while stopped, including modes/ownership; restore same origin/compatible binary. Restart invalidates devices, not workspaces. Never copy partial live state or delete keys to reopen setup. Factor loss uses recovery or stopped `recover --offline --origin`. Route-key rotation closes the exact route and requires a new current descriptor. TLS renewal restarts; no master-key re-encryption or origin mutation API.

## Qualification
If the default test volume cannot satisfy Center's owner or socket-path checks, set `REDEVEN_CENTER_TEST_DIR` to a fresh, short, private directory with trusted ancestors. Only the `environmentcenter` Go test binary uses it for its fixtures; the compiler and production services keep their normal paths.

`check_center.sh` and `REDEVEN_CENTER_BROWSER=1 TestCenterBrowserQualification` with `floeterm_native` use real browser/Gateway/Runtime/trusted TLS; WebKit is not Safari. `EXTERNAL_FIXTURE` selects owned remote state; keep factors private and clean optional fixtures/authorized model threads. `CAPACITY=1`: 100 signed members, 10 live tabs, 90 offline; `CONNECTOR_BIN` exercises worker restart. `SOAK_SECONDS=28800`: eight real hours of terminal/Flower/file round trips, no paid inference; distinguish fixture heap/RSS/browser memory. Interrupted/preflight-only runs do not qualify. `check_center_deployment.mjs` and Linux runner cover manifest, setup/restart/recovery, TLS/peer denial, systemd and nonroot container/Chrome. Use owned host/artifacts/TLS; remove owned units, containers, staging and state.

# Boundaries

Linux/trustedTLS required; installer provisions no DNS/cert/target Runtime. Changed source needs affected requalification. Procedures are not passes; private reports retain source/results/failures. October28 udesk26 Chrome verified display/input/disconnect, no backend clipboard/audio; manual text passed, DPMS/Safari unqualified.

# Evidence

`check_center_browser.mjs` owns optional `REDEVEN_CENTER_` lanes:
- `AUTH_BOUNDARIES`: five bad passwords, real cooldown/expiry. `PERMISSIONS`/`PORTAL_PERMISSIONS`: clipboard denial, verified keyboard effect, selection and grant/Retry.
- `ASSETS`: frozen hashes, no rebuild. `UPLOADS`: multipart bytes, idempotency and cleanup without inference.
- `NATIVE_PICKER` + `HEADED`, `NATIVE_SAVE`, `NATIVE_SAVE_PERMISSIONS`: actual OS cancel/select, exact bytes, real handle write failure with visible Retry and cleanup.
- `TERMINAL_RECOVERY`/`FLOWER_RECOVERY`: same session/command or thread/run/user/reply across offline/reopen, independently verified effects, no duplicate or paid inference.
- `CHILD_REOPEN`: 20 actual Chrome handoffs on a separate device, same cookie/resource, Env API denial and exact logout revoke without growth.

Automation filechooser is not OS Cancel; file modes are not persistent browser-grant revocation. Named lanes qualify no universal tools/transfers/permissions/eight-hour stability. Preserve failures; changed sources inherit no pass.
