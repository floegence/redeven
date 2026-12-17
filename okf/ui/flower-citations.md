---
type: UI Contract
title: Redi citations
tags: [ai, flower, markdown, citations]
lifecycle: contract
reviewed_at: "2026-12-17"
---
# Summary

Floret stores assistant sources with end-exclusive Unicode code-point ranges. Only safe credential-free HTTP(S) URLs link; marker IDs imply no URL. Provider/gateway annotations preserve title, URL and optional positions. Floret validates and binds them to canonical assistant fragments for current/historical projections.

# Contract

Metadata invalidates Markdown HTML while retaining stable code controls. Append unmatched sources after completion. Localize missing-source markers as unavailable.

# Boundaries

Floe parses GFM with CJK-aware emphasis for completed and streamed text. Display never modifies canonical messages or provider cache input. Preserve complete new sources and read legacy records without rewriting.

## Inline-code references
Use Floe `--inline-code-foreground` and `--inline-code-background` directly. Prose and table references use medium `0.96em` beside CJK text. Preserve link affordances.

Porcelain Light pairs graphite ink and pale neutral inset. Normal and selected text exceed 7:1. Fill contrast on white targets 1.12–1.2:1 for design only. Assistant quotes use published neutral ink, inset and thin rule unless Redi overrides the edge. Test dense multilingual tables, both materials, desktop/narrow widths, native selection and theme continuity.

Keep fenced code, copying and canonical content independent. Theme switches preserve focus, selection, DOM and geometry per [message appearance](flower-message-appearance.md).

## Source-card presentation
Collapse sources initially. Show count, up to four distinct stacked site icons and overflow count. Omit source copy buttons. Preserve inline links.

## Website icons
Redi bundles [200 website brands](../../assets/flower_source_icons.json) from pinned theSVG assets with audited per-icon licenses. Prefix recognized credential-free HTTP(S) Markdown links by most specific domain regardless of label (`cloud.google.com` gets Google Cloud, `google.com` Google). For local paths use file-browser art and filename rules, ignoring line/column suffixes and fragments for icon choice. Decorative marks preserve authored destinations, selection, copy and accessible names.

Keep pending links inert and unmarked. Reserve the same inline space for the pending slot, website mark and local file art so resolving a marked link does not rewrap its label. Remove the slot for unrecognized destinations. Never fetch prose favicons. Enhance source cards independently after Markdown rendering without restarting on toggle. Pass image bytes only to the renderer.

## Authored bibliography
Only assistant Markdown supports display-only bibliographies in unlabelled, `text` or `plaintext` fences. Never synthesize annotations or link prose numbers to provider metadata. Exclude user and external Markdown.

# Evidence

- [Provider mapping and stream consistency](../../internal/ai/model_gateway_citations_test.go)

- [Canonical historical blocks](../../internal/ai/floret_timeline_messages.go)
