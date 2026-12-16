---
type: UI Contract
title: Markdown diagram rendering
tags: [flower, markdown, diagrams, preview]
lifecycle: contract
reviewed_at: "2026-11-02"
---
# Summary

Flower and file Markdown render authored Mermaid through published Floe/Pele. Keep incomplete streaming fences copyable as code. Each closed fence owns one diagram. Retain SVG, focus and selection through later prose, terminal completion and identical snapshots.

# Contract

Dispose changed/removed regions and fence late results. Inherit host Dialog placement. Reserve preview viewport and release diagrams before replacement.

Map eight series variables to graph roles and retheme SVG via CSS in place. Retain source, copy feedback, errors and local retry. Expand via accessible Dialog with zoom/fit and Escape. Leave inline wheel free. Localize all controls.

# Boundaries

Load published renderer lazily for visible regions. Ship shared fixes through Floe to both hosts. Exclude Mermaid.js, alternative/private engines, sibling imports, package links and patched/copied upstream code.

Disable images and diagram links. Sanitize SVG and formula MathML upstream. Retain unsupported source verbatim. Source, edge, output and queue limits govern admission. Cancellation fences results without preempting synchronous Pele work. Measure browser tasks and qualify long threads.

# Evidence

- [File adapter](../../internal/envapp/ui_src/src/ui/file-markdown/mermaidPlugin.tsx) and adjacent tests verify source, stale roots, inherited ownership and disposal.
- [Flower adapter](../../internal/flower_ui/src/chat/markdown/FlowerMarkdownBlock.tsx) retains incremental region ownership; FlowerMarkdownDiagrams tests cover fence closure and escaping.
- [Production acceptance](../../scripts/check_flower_diagrams.mjs) exercises published host builds in Chromium/Electron for file loading, stream/snapshot retention, copy, theme, zoom/Escape, errors, lazy history and narrow views. Close supervised resources.
- Run [Explicit responsiveness qualification](../operations/flower-long-thread-gate.md) outside commit, integration and CI. Fixtures cannot certify arbitrary third-party syntax.
