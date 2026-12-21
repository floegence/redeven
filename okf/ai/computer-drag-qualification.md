---
type: Verification Evidence
title: Browser and native drag timing qualification
tags: [ai, computer-use, testing, evidence]
lifecycle: active_evidence
reviewed_at: "2026-10-28"
---
# Summary

Measure delivered press-to-release intervals separately for browser and native [scripts](computer-use-scripts.md). Retain failures alongside corrected assertions per [qualification](computer-use-qualification.md). Browser and native repairs need independent event timing.

# Contract

Separate adapter and real-provider results.

# Boundaries

Claim only tested paths and durations.

# Evidence

Oct 28 browser transports delivered ~5,007/5,004 ms for 5,000. DeepSeek 27/33 included faulty assertions and an extra click. Corrected attempts failed invalid/omitted waits before input. Later 9/9 included recovery.

Native repair moved ~17 ms release to ~502/5,002 ms for 500/5,000 and preserved early cancellation. AppKit/helper verified endpoints. Go rejects invalid durations. Initial 11/15 included parser/assertion defects. v0.25.1 direct checks passed. Model 4/5 retained `TAKEOVER_REQUIRED`. One repeated release remains unexplained after three source-marker passes (~1,003 ms). Git retains originals.
