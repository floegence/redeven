---
type: UI Contract
title: Redi citations
tags: [ai, flower, markdown, citations]
lifecycle: contract
reviewed_at: "2026-12-17"
---
# Summary

Floret validates provider/gateway titles, URLs and optional positions, binding sources to canonical assistant fragments across live and historical views. Ranges use end-exclusive Unicode code points. Only credential-free HTTP(S) URLs link. IDs imply no URL.

# Contract

Refresh Markdown HTML on metadata change. Keep code controls. Append unmatched sources on completion. Localize missing markers.

# Boundaries

Floe parses streamed and settled GFM with CJK-aware emphasis. Keep canonical messages, cache inputs and legacy records intact. Preserve complete new sources.

## Inline-code references
Use Floe `--inline-code-foreground` and `--inline-code-background`. Keep medium `0.96em` references beside CJK text in prose/tables. Preserve links.

Porcelain Light uses graphite on pale neutral inset. Normal/selected contrast exceeds 7:1. Target 1.12–1.2:1 fill on white for design only. Quotes use neutral ink, inset and thin rule unless Redi overrides edge. Test dense multilingual tables, both materials/widths, selection and theme continuity.

Keep fences and copy independent. Preserve focus, selection, DOM and geometry per [message appearance](flower-message-appearance.md).

## Source-card presentation
Collapse by default. Show count, ≤4 distinct stacked icons, overflow and inline links. No source copy button.

## Website icons
Redi bundles [200 website brands](../../assets/flower_source_icons.json) from pinned theSVG assets with audited licenses. Mark credential-free HTTP(S) links by most specific domain regardless of label (`cloud.google.com` gets Google Cloud, `google.com` Google). For local icons use file-browser rules ignoring positions/fragments. Preserve targets, selection, copy and accessible names.

Reserve equal inline space for inert unmarked pending links, brands and file art to prevent rewrap. Remove unknown slots. Never fetch prose favicons. Enhance cards separately after rendering. Toggle without restart. Send image bytes only to renderer.

## Authored bibliography
Limit displayed bibliographies to unlabelled, `text` or `plaintext` assistant fences. Never infer annotations or map prose numbers to metadata.

# Evidence

- [Provider mapping and stream consistency](../../internal/ai/model_gateway_citations_test.go)

- [Canonical historical blocks](../../internal/ai/floret_timeline_messages.go)
