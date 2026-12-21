---
type: Acceptance Contract
title: Computer use product qualification
tags: [ai, computer-use, desktop, testing]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Test built renderer, Runtime, decoder and adapter with default tools except explicit legacy waits. Cover budgets, prefixes, pre-focus checks, paging, images, delays, titles, staleness, scroll, conditions, async text, landmarks, reset, scripts, downloads and native entry.

# Contract

## Evidence/isolation
Retain canonical results, independent events/frames/hashes, cleanup and failures. Exclude native/provider/foreground checks from ordinary and exact-main gates. Verify one Service/UI effect despite encoding loss or invalid optional result. Test both adapters for pre-input cancel/revoke and terminal unknown ACK.

## DeepSeek
Run `GOWORK=off REDEVEN_COMPUTER_RELIABILITY_E2E=1 go test ./internal/ai -run '^TestComputerReliabilityDeepSeek$' -count=1 -v -timeout=22m` using absolute [fixture](../../internal/ai/computer_reliability_qualification_test.go) config, evidence and installation paths, production Service, published Floret, configured deepseek-flash and catalog Chromium. Repeat once by default (max five, ≤3 concurrent browsers). Serialize native tests. Set absolute REDEVEN_COMPUTER_NATIVE_TEST_HOST beside signed Desktop Access. Stage published Swift via stage_desktop_access.mjs. Grant staged app except disposable protocol fixtures. Protect config, secrets and thread hashes.

Check ThreadToolResultReader for predispatch rejection, data.script_error and confirmed prefixes. Compare values, totals, single input/export and bytes to events. Cover stale refs without input, frame/account isolation, batches, varying roles, dynamic/shadow content, >2,800 nodes and same-name downloads. Caught uniqueness failures block input. Keep safe method/reason/prefix.

## Browser/native
Vary zoom/DPR. Verify CDP/AX preparation, one wheel event (zero on rejection) and exact multichunk QuickJS → Runtime → Chromium downloads. [Native checks](../../internal/ai/computer_native_qualification_test.go) cover zero/one/multiple/minimized windows, Swift input/focus/images and interrupted AppKit drags at 0/1/500/5000 ms. Check event balance and endpoint. Pause on focus change, invalidate restoration on external input and resume explicitly.

## Viewer continuity

Run [viewer checks](../../internal/envapp/ui_src/scripts/checkDesktopComputerViewer.mjs) via [supervisor](../../desktop/scripts/check-computer-viewer.mjs) or isolated dev Desktop CDP with evidence directory and catalog archive. Compare 3 FPS pointer tip to actual clicks. Verify one save over 69 results, decoded frames, drag position, window continuity and closure. REDEVEN_COMPUTER_VIEWER_INTERACTIONS=1 checks hover, coordinate, double and secondary clicks, drag and wheel against trusted events. Cover keyboard silence, reduced motion, zoom, rate changes and 13 hidden calls before restore. Record requests/cleanup.

## Carriers
Observe built Desktop preload with isolated exact provider config and original identity. Linux Webtop may copy CDP passively. Fail missing frames and list unqualified paths. checkDesktopSystemBrowser.mjs exercises real Runtime, extension and Native Messaging with deterministic provider, help before selection and continuation after connection. Reap threads, servers, processes and ports. Separate late decode, expiry, queue, selection and close tests.

# Boundaries

Respect [media](computer-use-media.md) and [takeover](computer-use-takeover.md). Avoid arbitrary app/account claims. Freeze hashes, rerun affected checks after integration and retain exact-main gate.

# Evidence

[Provider](computer-use-provider-evidence.md) and [history](computer-use-qualification-evidence.md) scope results. Git `072007763` retains local passes with opt-in skips.

Connected Chrome GSC remains unqualified after URL, isolation, lifetime, text/ref failures and unexplained interruptions (`97660d396`, `26f8a1f88`, `05ae7a650`). Exclude private bytes and remote CI claims.
