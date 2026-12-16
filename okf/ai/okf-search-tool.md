---
type: AI Tool Contract
title: OKF tool suite
tags: [ai, okf, ui]
lifecycle: contract
reviewed_at: "2026-11-04"
---
# Summary

Redeven exposes the embedded OKF bundle through read-only `okf_get_index`, `okf_search`, and `okf_open` builtin tools. Redeven projects bounded safe results into Floret v7.26.0 structured Activity rows, and the shared Flower surface expands those rows without reading raw OKF result JSON.

# Contract

## Mechanism
Load once. Index directory sections and score summaries/sections in memory. Activity uses `ToolPresentationSpec` labels/actions without IDs, paths or raw results.

## Tool workflow
1. `okf_get_index` browses `okf/index.md` sections, summaries and counts.
2. `okf_search` returns bounded candidates, query snippets and best section ID/title. Rank title/Summary above body. Catalog and search Evidence narrative.
3. `okf_open` takes ID/path. Read Summary then relevant section over snippets. Only `evidence` returns bounded evidence text and refs. Elsewhere omit Evidence unless `include_evidence` requests refs only.

# Boundaries

Read-only repository knowledge. Verify against source/terminal. Use external sources for web, third-party, news, market and pricing facts.

# Evidence

- `redeven:internal/okf/search.go:17` - Source.
