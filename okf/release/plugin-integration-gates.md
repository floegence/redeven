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

`scripts/check_plugin_integration.sh` verifies authenticated Host, routes/origins/CSRF, inspection/leases, confirmation and placement under the published runtime. Bind lost install replies to original durable request and distinguish mutation outcome from execution status. Mocks cannot establish native readiness.

`desktop/scripts/check-plugin-storage-recovery.mjs` exercises verified bundle with isolated state: unavailable admission, stopped opaque relocation, exact identity, sandbox WASM, inspected update/restart and reachable author history. Record cleanup. Actual user-profile recovery needs its own verified dependency/conflict review.

## First presentation qualification

`desktop/scripts/check-plugin-first-presentation.mjs` holds one original module response or bridge initialization message then forwards it unchanged once to real Host/Worker. Use verified bundle, isolated state and public Weather/Mind Map packages. Change theme mid-open; verify retained DOM/input across modes and fresh document after close. Retire held request on forwarding; no evaluating stale frame on cleanup.

`REDEVEN_PLUGIN_PRESENTATION_MOTION_CASES` supplies reviewed selectors/package. At `app_ready` compare actual colors, opacity, transform and finite motion over 24 frames (light/dark, normal/delayed module). A dark class/stable geometry proves no pixel stability. Bind hashes/bundle, bound waits and supervise cleanup. This measures presentation, not latency. Author-restart separately checks draft/composer/terminal and visible diagnostics; hidden editor is not proof of loss. Explicit lanes outside pre-push.

[Plugin Flower](../ai/flower-plugin-conversations.md) requires installed SDK/official chat, real model/native approval, isolation, MCP and uncertainty tests. Shared Flower changes still require full long-thread qualification; these checks cannot replace it.

# Boundaries

CI/release owns validation order/exact-main provenance. This gate introduces no second release manifest, package parser or transport.

# Evidence

November 8 macOS ARM64/ReDevPlugin 3.24.1/Floe 0.101.1 qualified isolated retention/Worker/update/restart. Activation repair passed both lanes/five repeats; removal reproduced first-read 404. Earlier passes and wrong remote selection do not certify recovery. Rebased 214c0b839/rebuilt 1a3b8aec6fed and /tmp/plugin-{readiness,activation-fixed,profile-recovery,rebased-native} retain profile-specific identities/cleanup; do not generalize to other profiles.
