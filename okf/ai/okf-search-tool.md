---
type: AI Tool Contract
title: OKF tool suite
tags: [ai, okf, ui]
lifecycle: contract
reviewed_at: "2026-11-04"
---
# Summary

Redi exposes the embedded bundle through read-only `okf_get_index`, `okf_search` and `okf_open` tools. Redeven projects bounded results into Floret v7.26.0 structured Activity rows. The shared surface expands those rows without parsing raw result JSON.

# Contract

## Mechanism
Load once. Index directory sections and score summaries/sections in memory. Activity uses `ToolPresentationSpec` labels/actions without IDs, paths or raw results.

## Tool workflow
1. `okf_get_index` browses `okf/index.md` sections, summaries and counts.
2. `okf_search` ranks title/Summary above body, including Evidence. Return bounded candidates, snippets and best section ID/title.
3. `okf_open` by ID/path. Prefer Summary then relevant section over snippets. Only `evidence` returns bounded text and refs. Else omit Evidence unless `include_evidence` requests refs only.

# Boundaries

Verify read-only repository knowledge against source/terminal. Use external sources for web, third-party, news, market and pricing.

# Evidence

- `redeven:internal/okf/search.go:17` - Source.
