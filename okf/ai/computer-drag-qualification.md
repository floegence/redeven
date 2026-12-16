---
type: Verification Evidence
title: Browser and native drag timing qualification
tags: [ai, computer-use, testing, evidence]
lifecycle: active_evidence
reviewed_at: "2026-10-28"
---
# Summary

Measure drag duration from delivered press and release events. [Script contracts](computer-use-scripts.md) define behavior and [qualification](computer-use-qualification.md) defines acceptance. Keep original failures alongside corrected assertions. Browser and native paths require independent observations of actual event timing.

# Contract

Report deterministic adapter checks separately from real-provider outcomes.

# Boundaries

Event timing qualifies only the tested paths and durations.

# Evidence

October 28 browser transports delivered ~5,007/5,004 ms for 5,000 ms. DeepSeek 27/33 included assertion faults and an extra click. Corrected attempts failed invalid/omitted waits before input. Later 9/9 includes recovered errors.

Native repair moved ~17 ms release to ~502/5,002 ms for 500/5,000 ms, preserving early cancellation. AppKit/helper receipts verify endpoints. Go rejects invalid durations. Initial model 11/15 included assertion/parser defects. v0.25.1 direct tests passed. Model 4/5 retained `TAKEOVER_REQUIRED`. One repeated release remains unexplained after three source-marker passes (~1,003 ms). Git retains originals.
