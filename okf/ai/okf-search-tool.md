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
Load the embedded bundle once; index directory sections and score summaries/sections in memory. Activity uses `ToolPresentationSpec` labels and operations, not internal IDs, paths or unfiltered results.

## Tool workflow
1. `okf_get_index`: browse `okf/index.md` by section with summaries and section counts.
2. `okf_search`: get bounded candidates, query-specific snippets and best section ID/title. Title/Summary outrank body; Evidence narrative is searchable and catalogued.
3. `okf_open`: by concept ID or path, open Summary first, then one section for detail. Snippets are not contracts. Default omits Evidence; opening `evidence` returns bounded narrative and references, whereas `include_evidence` elsewhere adds only structured references.

# Boundaries

Read-only repository knowledge, not web, third-party or current news/market/pricing facts. Verify source conclusions against files or terminal evidence. Never mutate source or dist through these tools.

# Evidence

- `redeven:internal/okf/search.go:17` - Source.
