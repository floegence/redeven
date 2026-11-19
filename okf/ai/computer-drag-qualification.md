---
type: Verification Evidence
title: Browser and native drag timing qualification
tags: [ai, computer-use, testing, evidence]
lifecycle: active_evidence
reviewed_at: "2026-10-28"
---
# Summary

Browser drag timing is measured from actual input events, with all model and
assertion failures retained. [Script contracts](computer-use-scripts.md) define
behavior; [qualification](computer-use-qualification.md) defines the test lane.
Browser measurements certify only the tested browser paths and durations.

# Contract

Measure drag duration between delivered press and release events. Keep
deterministic adapter assertions separate from real-provider task outcomes,
and retain original failures when correcting test expectations.

# Boundaries

Browser qualification neither changed nor timed native delivery. The subsequent native repair has separate evidence. Local event spans do not guarantee arbitrary application actions or general model reliability. Retain all original failures.

# Evidence

October 28 browser repair delivered ~5,007/5,004 ms for 5,000 ms in both transports. Original DeepSeek 27/33 retained assertion faults and an extra click; corrected attempts still failed invalid/omitted waits before input. Later 9/9 includes recovered model errors.

Native fix changed premature ~17 ms release to ~502/5,002 ms for 500/5,000 ms, including early cancellation release. AppKit/production-helper receipts verify endpoints; Go rejects invalid durations. Original model 11/15 had assertion/parser defects. Final v0.25.1 direct tests passed, but model 4/5 retained `TAKEOVER_REQUIRED` and a repeat produced one unexplained release. Three later source-marker passes (~1,003 ms) do not explain it. Git retains original runs; browser timing is not native or arbitrary-app assurance.
