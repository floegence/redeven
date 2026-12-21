---
type: Validation Guide
title: Host application picture performance
tags: [applications, performance, validation, display]
lifecycle: active_evidence
reviewed_at: "2026-10-22"
---
# Summary

Floe Native Apps owns capture and codec. Redeven qualifies picture modes by observed pixels and bytes. Record host, browser, source dimensions, workload, transport and failed budgets. Limit comparisons to measured conditions, excluding video, WAN and physical display claims.

# Contract

## Reproducible measurements
Match host/browser/size/workload. Record SSH overhead.

- Time DOM key through remote app to changed canvas at next rAF. Across modes require nearest-rank P95 <150 ms over 20 samples, <250 ms during continuous scroll including Save data.
- Count one changed canvas/rAF. Motion first requires ≥25 FPS scrolling.
- Count WebSocket data/JSON excluding framing and retransmits. Idle <0.25 Mb/s (ideally zero), motion <5 Mb/s in Automatic/Clarity/Save data or <15 in Motion first.
- Decode ≤2 current frames plus one retired. Never reconnect on picture change. Time first frame from navigation.

## Published-module product results
Ubuntu loopback 0.21.0 passed. Automatic Mb/s, Motion FPS, static/scroll P95 ms respectively were 2.14, 27, 46–65/129–237 in sandboxed Chrome 153 and 4.37, 37.4, 65–81/99–231 in Firefox.

## Observed native pipeline improvement
Ubuntu 26.04 amd64, sequential 0.20→0.21, Chrome 153.0.8010.36 (1292×753) and Firefox 155.0.1 (1000×700).

|Mb/s, FPS, input P95 ms|Baseline|Automatic|Motion first|Save data|
|---|---|---|---|---|
|Chrome|25.04, 25.1, 59.6|1.59, 19.4, 52.8|10.61, 34, 49.9|0.64, 8.8, 81.3|
|Firefox|30.64, 32.4, 103.3|2.20, 28.7, 54.5|6.53, 37.4, 54.5|0.59, 7.9, 78.3|

# Boundaries

150 ms applies to document acceptance only.

# Evidence

See `internal/hostapps/client_stream_test.go`, `testdata/client_stream.html`, `scripts/host_application_stream_acceptance.mjs` and `check_host_application_input.mjs`.
