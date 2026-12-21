---
type: UI Contract
title: File preview rendering, formats and viewport
tags: [ui, files, preview, viewport, rendering]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Redeven authorizes each source and mode. Published renderers parse and lay out documents. Keyboard, menu and content actions follow the active document and restore focus. Local errors retain original bytes and Retry. Theme, window and document changes never grant permissions.

# Contract

## Viewport and formats

[Layers](env-app-floating-layer-order.md) clamp controls and scroll locally. Fit to CSS extent excluding padding and scrollbars, ignoring canvas transforms. Center fractional fits. Actual and manual zoom reach every edge. Fence one renderer per PDF/PPTX page. Keep native PDF layers and Word math.

More/Mod+F opens a bounded overlay for text, code, Markdown, PDF, Office, HTML and sheets. Count and navigate literal case-insensitive matches with Enter/Shift+Enter without replacing nodes, selecting controls or shifting content. Escape closes Find first. Reset on replacement. Use native Monaco/PDF/sheet search, all-slide PPTX index, DOCX ranges and private HTML channel.

Editable [Sheets workbooks](../architecture/sheets.md) live in Docs. Lazy `@silurus/ooxml` opens copied XLSX/CSV/TSV with `XlsxWorkbook.load` and `XlsxSheetViewer.fromWorkbook`. Show visible sheets with published styling, merges, cache and XLSX comments. Exclude ExcelJS, 200×50 clipping, legacy binary formats, links and GoogleFonts. Serialize and fence file/sheet/query. Keep `findNext`, `matchIndex` and `total` distinct from `setSelection`. Preserve zeros, long IDs and formula literals across source/table. Encoding applies to tables only. Edit and truncated views use source. Enforce 20 MiB, 100,000 rows, 1M cells, 64 MiB UTF-8 and 128 MiB JSON. Dispose viewer before workbook and retain errors. Commit DOCX off-DOM by identity. Require known license/router/WASM hashes. Measure installer size separately.

Contents starts closed per document, closes on jump and requires headings. Floe/Pele own diagrams. Flat canvas uses shell roles with independent `file-preview-background` and `file-preview-foreground` overrides. Include Markdown margins, quotes and semantic alerts. Exclude chrome and authored HTML/PDF/Office/media/Monaco interiors. Preserve ≥4.5:1 text contrast, scroll, focus and DOM across themes.

## Bounded reads

Both hosts use [shared budgets](../../internal/flower_ui/src/preview/filePreviewPolicy.ts). Reject known oversize before transfer. Authorized fs/read_file with `require_complete` returns only size and truncation metadata above the remaining byte budget. Show delayed progress, Cancel and Retry for cancellation or transient errors. Ignore late results. Offer authorized download or folder actions at hard limits.

Text, code and logs above 2 MiB use aligned read-only 2 MiB sections with direct, first and last jumps. Find stays local. Finish each UTF-8 character where it starts with ≤3 lookahead bytes. Avoid guessed line numbers. Reauthorize each `text_offset` on `text_preview_paged` routes. Page verified attachments locally.

## Conversation tables

Keep authorized references in cells and deduplicate full-width previews below. Preserve ownership on resize. Resolve relative to the conversation or source document without expanding access.

## HTML

HTML/HTM/XHTML (case-insensitive) always uses a full-pane, internally scrolling opaque iframe with allow-scripts, allow-pointer-lock and no-referrer. Keep CSP through 20 MiB. Never mount prefixes or use shell DOM or authenticated navigation. [Inline limits](flower-inline-media.md) apply in chat. Source edits require write access and ≤2 MiB. Attachment snapshots stay immutable.

Reuse placement and loaded frames across unrelated changes. Fence presentation, messages and links by revision. Load opportunities prove presentation only. Delay pending notices only. Inactive frames reject input and pause media. Avoid autoplay and forced canvas suspension. Floe owns private bootstrap and gesture-only pointer lock. Release on blur, inactivity, minimize (even with Desktop backgroundThrottling=false) or first Escape before Find/window. Require a new gesture. Localize the opaque 3s hint without moving content or replacing the game.

## PPTX

Lazy Floe/pptx opens slides directly. Warn only for disabled or incomplete content. Ship original licenses, ECMA, dependency and MPL source.

# Boundaries

[Window actions](file-preview-window-actions.md) own drafts and close. Reject forged, sibling, synthetic and retired actions. Navigation grants no adjacent asset or editor access. Preserve wheel and attachment boundaries.

# Evidence

November 13 private 3D fixture passed lock, camera, Escape, visibility, minimize, retention and cleanup in production HtmlPreviewPane (Floe 0.101.23, Chromium, Electron 45.1). Redi and latency remain separate. check-office-preview covers offline formats, search, sheets and native PDF. Office and installer parity remain separate. OOXML rendered all four visible sheets from a private ExcelJS 4.4 comment crash. Generated tests cover comments, hidden sheets, merges, literal IDs, cache and BA301. Git retains hashes only.
