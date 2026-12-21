---
type: Performance Qualification
title: Computer use paired model measurements
tags: [ai, computer-use, browser-use, performance]
lifecycle: active_evidence
reviewed_at: "2026-11-01"
---
# Summary

Compare visual primitives and semantic scripts on identical production Redi/Floret/model/browser tasks. Reject missing, duplicate or unmeasured samples. Headless runs exclude native desktop and Chrome focus. Both require independent product qualification.

# Contract

Use DeepSeek `deepseek-v4-flash-vision-exp` for both GUI tasks. Exclude CLI and direct HTTP. Keep failures by revision.

# Boundaries

## Schema version 2 qualification
Oct 13, 2026 retained 18 measured samples with provider usage. Visual dynamic-form Save timed out (`floret_effect_outcome_unknown`) without replay. Exclude September runs.

## Earlier qualification
Sept 17 managed fixtures (three repeats, zero foreground operations) accepted runs 4–5 only. Both methods passed 9/9 with 42.1–46.2% fewer requests, 92.7–95.2% fewer image bytes and 40.7–41.9% lower median time for scripts. Git `3c8f9eca3` retains all five runs including missed submission.

# Evidence

- `redeven:internal/ai/computer_benchmark_test.go` - Tests.
- `redeven:scripts/run_computer_benchmark.mjs` - Source.
