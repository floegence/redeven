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

[Layers](env-app-floating-layer-order.md) clamp controls and scroll locally. Fit CSS extent excluding padding, scrollbars and canvas transforms. Center fractional fits. Preserve edges at actual/manual zoom. Fence one renderer per PDF/PPTX page. Keep native PDF layers and Word math.

More/Mod+F overlays Find on text, code, Markdown, PDF, Office, HTML and sheets. Count literal case-insensitive matches. Enter/Shift+Enter navigates without replacing nodes, selecting controls or reflow. Escape closes Find first. Reset on replacement. Use native Monaco/PDF/sheet search, PPTX all-slide index, DOCX ranges and private HTML channel.

Edit [Sheets workbooks](../architecture/sheets.md) in Docs. Lazy `@silurus/ooxml` opens copied XLSX/CSV/TSV via `XlsxWorkbook.load` and `XlsxSheetViewer.fromWorkbook`. Render visible sheets, styles, merges, cache and XLSX comments. Exclude ExcelJS, 200×50 clipping, binary legacy formats, links and GoogleFonts. Serialize and fence file/sheet/query. Separate `findNext`, `matchIndex` and `total` from `setSelection`. Preserve zeros, long IDs and formula literals. Encoding affects tables only. Edit/truncation use source. Limits are 20 MiB, 100,000 rows, 1M cells, 64 MiB UTF-8 and 128 MiB JSON. Dispose viewer before workbook, retaining errors. Commit DOCX off-DOM by identity. Verify license/router/WASM hashes. Measure installer separately.

Contents requires headings, starts closed and closes on jump. Floe/Pele own diagrams. Use shell roles and independent `file-preview-background` and `file-preview-foreground` overrides for canvas, Markdown margins, quotes and alerts. Exclude chrome and authored HTML/PDF/Office/media/Monaco interiors. Preserve ≥4.5:1 contrast, scroll, focus and DOM across themes.

## Bounded reads

Apply [shared budgets](../../internal/flower_ui/src/preview/filePreviewPolicy.ts) before transfer on both hosts. Reject known oversize. Above remaining budget, authorized fs/read_file with `require_complete` returns size/truncation only. Delay progress. Offer Cancel, Retry after cancellation/transient failure and authorized download/folder actions at hard limits. Ignore late results.

Page text/code/logs above 2 MiB in aligned read-only 2 MiB sections. Offer direct/first/last jumps and local Find. Finish UTF-8 characters with ≤3 lookahead bytes. Never guess lines. Reauthorize each `text_offset` on `text_preview_paged`. Page verified attachments locally.

## Conversation tables

Keep authorized cell refs. Deduplicate full-width previews below. Preserve owner on resize. Resolve in conversation or source scope.

## HTML

Render HTML/HTM/XHTML case-insensitively in a full-pane scrolling opaque iframe with allow-scripts, allow-pointer-lock and no-referrer. Enforce CSP through 20 MiB. No prefixes, shell DOM or authenticated navigation. Chat uses [Inline limits](flower-inline-media.md). Source edits require write and ≤2 MiB. Attachments stay immutable.

Retain placement and frames across unrelated changes. Fence presentation, messages and links by revision. Load proves presentation only. Delay only pending notices. Inactive frames reject input and pause media. Avoid autoplay or forced canvas suspension. Floe owns private bootstrap and gesture-only pointer lock. Release on blur, inactivity, minimize (even with Desktop backgroundThrottling=false) or first Escape before Find/window. Require fresh gesture. Localize the opaque 3s hint without reflow or game replacement.

## PPTX

Lazy Floe/pptx opens slides. Warn only on disabled/incomplete content. Ship original licenses, ECMA, dependency and MPL source.

# Boundaries

[Window actions](file-preview-window-actions.md) owns drafts and close. Reject forged, sibling, synthetic and retired actions. No implicit asset/editor access. Preserve wheel and attachment boundaries.

# Evidence

November 13 private 3D fixture passed lock, camera, Escape, visibility, minimize, retention and cleanup in production HtmlPreviewPane (Floe 0.101.23, Chromium, Electron 45.1). check-office-preview covers offline formats, search, sheets and native PDF. Test Redi, latency, Office and installer parity separately. OOXML rendered four visible sheets from a private ExcelJS 4.4 comment crash. Generated tests cover comments, hidden sheets, merges, literal IDs, cache and BA301. Git retains hashes only.
