---
type: Release Contract
title: Plugin integration gate
tags: [release, plugin, integration, ui]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Qualify published ReDevPlugin against Redeven authority, placement and runtime lifetime using isolated profiles and exact artifacts. Assert first presentation before delayed reads settle; copied contracts, implicit grants, stale projections and cross-profile effects fail.

# Contract

`scripts/check_plugin_integration.sh` checks owner/session, origin/CSRF/effect policy, observability, exact source/package inspection, runtime target/hash/lease, AppServer/Local UI routes, permissions/FIFO confirmation, Activity/Workbench placement and close reconciliation. Lost install replies query the same durable request; execution status is distinct from mutation outcome. No duplicate parser or unknown-write replay. Mock containers cannot qualify real runtime behavior.

`desktop/scripts/check-plugin-storage-recovery.mjs` requires a verified Desktop bundle and published owner APIs. In isolated state qualify unavailable admission, stopped-runtime opaque relocation, exact identities, sandbox WASM execution, inspected update, restart execution and reachable author history. Record bundle/process cleanup. Actual user-profile recovery additionally requires inspecting dependency links/conflicts and verifying its supported transaction.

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

Author-restart verifies composer/draft and terminal continuity; retain visible readiness diagnostics/stderr on failure. Hidden composers do not prove lost data. These lanes are explicit, outside pre-push.

[Plugin Flower](../ai/flower-plugin-conversations.md) requires installed SDK/official chat, real model/native approval, isolation, MCP and uncertainty tests. Shared Flower changes also require full long-thread qualification. Integration checks cannot substitute for native/model/performance evidence.

# Boundaries

CI/release owns validation order/exact-main provenance. This gate introduces no second release manifest, package parser or transport.

# Evidence

November 8 macOS ARM64/ReDevPlugin 3.24.1/Floe 0.101.1 qualified isolated retention/Worker/update/restart. Activation repair passed both lanes/five repeats; removal reproduced first-read 404. Earlier passes and wrong remote selection do not certify recovery. Rebased 214c0b839/rebuilt 1a3b8aec6fed and /tmp/plugin-{readiness,activation-fixed,profile-recovery,rebased-native} retain profile-specific identities/cleanup; do not generalize to other profiles.
