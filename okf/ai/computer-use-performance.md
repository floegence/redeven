---
type: Performance Qualification
title: Computer use paired model measurements
tags: [ai, computer-use, browser-use, performance]
lifecycle: active_evidence
reviewed_at: "2026-11-01"
---
# Summary

Paired production Flower/Floret/model/browser fixtures compare visual primitives with semantic scripts on the same tasks. Keep all failures and reject missing, duplicate or unmeasured samples. Headless results do not certify native desktop or Chrome focus; those require separate product qualification.

# Contract

Use the same DeepSeek `deepseek-v4-flash-vision-exp` for both GUI tasks. Exclude CLI and direct HTTP. Preserve failures in separate evidence directories per revision.

# Boundaries

## Schema version 2 qualification
2026-10-13 retained 18 measured schema-v2 samples with provider usage. Visual dynamic-form Save timed out (`floret_effect_outcome_unknown`) without replay. Exclude September runs from v2.

## Earlier qualification
2026-09-17, three repetitions each in managed browser fixtures.

| Run | Requests reduced | Image bytes reduced | Median time reduced | Visual / semantic success | Accepted |
| --- | --- | --- | --- | --- | --- |
| 1 | 33.3% | 86.1% | 21.2% | 9/9 / 8/9 | No |
| 2 | 43.1% | 90.4% | 35.8% | 9/9 / 8/9 | No |
| 3 | 36.6% | 91.1% | 19.1% | 9/9 / 9/9 | No |
| 4 | 42.1% | 95.2% | 40.7% | 9/9 / 9/9 | Yes |
| 5 | 46.2% | 92.7% | 41.9% | 9/9 / 9/9 | Yes |

Run 1 missed submission, prompting return-shape and verification guidance. Zero foreground operations reported within fixture scope.

# Evidence

- `redeven:internal/ai/computer_benchmark_test.go` - Tests.
- `redeven:scripts/run_computer_benchmark.mjs` - Source.
