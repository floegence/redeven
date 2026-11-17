---
type: Release Contract
title: Plugin integration gate
tags: [release, plugin, integration, ui]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Plugin gate checks released ReDevPlugin Host/market against Redeven authority, placement, renderer and Desktop lifecycle. Use published packages/isolated profiles; copied platform paths, implicit grants, second bridges and stale projections fail instead of fabricating integration.

# Contract

The focused gate checks authenticated Host construction, owner/session mapping,
origin/CSRF/action policy, runtime path/target/hash/health/lease replay, storage,
network, events and canonical AppServer/Local UI delegation.

Package checks bind exact publisher/plugin/instance, source provenance, inspected
bytes/hash and owner/session. Public URL, GitHub and upload share inspect-review
admission and released durable install receipts/query reconciliation. Installation
enables the package but grants no permissions; unknown effects never replay.
Market previews and progress consume verified facts, never a second parser.

UI checks cover generated DTOs/revisions, generic permission IDs and review,
FIFO confirmation, close-before-placement, Shell-root Activity windows, persisted
Workbench widgets, exact-surface reconciliation and cross-placement ordering.
The dependency scan rejects copied platform code, legacy proxy/bootstrap/base64
packages and a second bridge. Mock containers alone do not qualify integration.

## First presentation qualification

`desktop/scripts/check-plugin-first-presentation.mjs` uses a verified bundle,
public Weather/Mind Map packages and isolated state. It holds a module response
or one original initialization bridge message, then forwards unchanged to the
real Host/Worker over session HTTP. It changes theme during opening, samples frames,
and checks retained DOM/input across modes and fresh identity after close.
Reports bind package hashes and bundle identity; supervised cleanup is required.
The driver retires its held restoration request when forwarding it once; cleanup
must not evaluate the old frame after close/reopen. Release waits are bounded.

Optional reviewed package fixtures use `REDEVEN_PLUGIN_PRESENTATION_MOTION_CASES`
with explicit package name and content/control/module selectors. The driver records
computed background/text colors, content opacity/transform and finite CSS motion
at `app_ready`, then compares 24 consecutive frames. Light/dark normal and held-module
cases cover latest-theme delivery and retained search input across modes. These
are visual correctness assertions, not opening-latency or runtime-performance gates.
An HTML dark class and stable geometry alone do not certify stable pixels.

## Native retained-state qualification

`desktop/scripts/check-plugin-storage-recovery.mjs` requires an explicit verified Desktop bundle. Published owner APIs seed an isolated legacy installation and author workspace. The native lane reproduces unavailable admission, stops the isolated Runtime, relocates opaque bytes, verifies exact package/instance retention, executes a real WASM worker through the dedicated-origin sandbox, commits an inspected update and repeats execution after restart. Creation history remains reachable over the live plugin window. Its report records bundle identity, assertions and owned-process cleanup. A passed synthetic seed does not certify an arbitrary user profile: inspect its actual relocation inputs, including dependency links and conflicting targets. Never report that profile recovered without applying and verifying its supported transaction.

The existing author-restart lane separately verifies composer/draft continuity and retained terminal state. On failure it preserves the visible readiness diagnostics and isolated Runtime stderr before owned cleanup, so a hidden composer cannot be mistaken for lost draft data. Both lanes are explicit acceptance, not additions to the pre-push gate.

# Boundaries

The main CI and release gate owns validation ordering and exact-main provenance. This concept owns only integration behavior and its focused renderer/Desktop evidence; it does not create a second package parser, release manifest, or transport implementation.

# Evidence

November8 macOSARM64,published ReDevPlugin3.24.1/Floe0.101.1: retained-state/sandbox/Worker/update/restart/history/uninstall passed scoped runs,not live generation. Author restart exposed first-read404 before access registration; activation barrier repair passed both lanes/five repeats with zero owned processes,removing barrier reproduced404. Earlier passes never qualify repair.

Authorized offline relocation retained nine opaque entries,55link targets/inodes/config;selected local profile retained three installs/two authors after restart. Initial mistaken remote selection remains failed. Rebased214c0b839/rebuilt1a3b8aec6fed verified native retention/update/restart/history/cleanup,no unrecovered-profile claim. scripts/check_plugin_integration.sh owns reproducibility; Git retains exact runtime digests and /tmp/plugin-{readiness,activation-fixed,profile-recovery,rebased-native} report identities/adverse attempts.
