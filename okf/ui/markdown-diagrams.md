---
type: UI Contract
title: Markdown diagram rendering
tags: [flower, markdown, diagrams, preview]
lifecycle: contract
reviewed_at: "2026-11-02"
---
# Summary

Redi and file Markdown render authored Mermaid through published Floe/Pele. Keep incomplete streaming fences copyable as code. Each closed fence owns one diagram. Retain SVG, focus and selection through later prose, terminal completion and identical snapshots.

# Contract

Dispose changed/removed regions and fence late results. Inherit Dialog placement. Reserve preview viewport and release before replacement.

Map eight series variables to graph roles. Retheme SVG via CSS in place. Preserve source, copy feedback, errors and retry. Expand in accessible Dialog with zoom/fit and Escape. Free inline wheel. Localize controls.

# Boundaries

Lazy-load visible diagrams. Ship shared fixes through Floe. Exclude Mermaid.js, private/alternate engines, sibling imports, package links and patched/copied upstream code.

Disable images/links. Sanitize SVG and formula MathML upstream. Preserve unsupported source verbatim. Limit source, edges, output and queue. Fence cancellation without preempting synchronous Pele. Measure browser tasks and qualify long threads.

# Evidence

- [File adapter](../../internal/envapp/ui_src/src/ui/file-markdown/mermaidPlugin.tsx) tests source, stale roots, ownership and disposal.
- [Redi adapter](../../internal/flower_ui/src/chat/markdown/FlowerMarkdownBlock.tsx) owns incremental regions. FlowerMarkdownDiagrams tests closure/escaping.
- [Production acceptance](../../scripts/check_flower_diagrams.mjs) checks Chromium/Electron builds for file loading, stream/snapshot retention, copy, theme, zoom/Escape, errors, lazy history and narrow views. Close supervised resources.
- Run [qualification](../operations/flower-long-thread-gate.md) outside commit, integration and CI. Fixtures cannot certify arbitrary syntax.
