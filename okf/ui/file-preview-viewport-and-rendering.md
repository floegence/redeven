---
type: UI Contract
title: File preview rendering, formats and viewport
tags: [ui, files, preview, viewport, rendering]
lifecycle: contract
reviewed_at: "2026-11-25"
---
# Summary

Product owns source/authority/modes; released renderers own parsing/layout. More/headerless Find is a bounded overlay without viewport movement. Active-document keyboard/menu/content share ownership and restore focus. Local errors retain original bytes/Retry; switching themes,documents or windows never silently changes permissions.

# Contract

## Viewport and formats

[Floating layers](env-app-floating-layer-order.md) clamp controls with local scroll. Fit uses local CSS extent minus padding/scrollbar, not transformed canvas. Center the whole fitted image even at fractional sizes; actual/manual zoom scrolls to all edges. Fence one PDF/PPTX renderer per page. Published renderers own layout, including native PDF layers and Word math.

More/Mod+F searches the active text, code, Markdown, PDF, Office, HTML or sheet document, not media. Literal case-insensitive counts/navigation and Enter/Shift+Enter/Escape must not replace nodes, select controls or reflow content. Reset on replacement; Escape closes Find first. Use native Monaco/PDF/sheet search, all-slide PPTX index, DOCX ranges and private HTML channel.

Lazy `@silurus/ooxml` opens copied XLSX/CSV/TSV via `XlsxWorkbook.load` and `XlsxSheetViewer.fromWorkbook`. Only visible sheets; upstream owns styles/merges/cache/comments. No ExcelJS, artificial 200×50 truncation or legacy binary Office fallback. Serialize/fence file/sheet/query. Use `findNext`, `setSelection`, `matchIndex` and `total`; distinguish match from selection. Delimited source/table preserves zeros, long IDs and formula literals. Edit/truncated uses source; encoding is table-only. Limits: 20 MiB, 100,000 rows, 1M cells, 64 MiB UTF-8, 128 MiB JSON. Disable links/GoogleFonts; comments XLSX only. Dispose viewer before workbook; retain errors. DOCX commits off-DOM by identity. Verify published license/router/WASM hashes; reject unknown. Build size is not installer size.

Contents starts closed, resets per document, closes on jump and disables without headings. Floe/Pele own diagrams. Flat reading canvas defaults to shell roles; `file-preview-background` and `file-preview-foreground` override independently. Include Markdown margins, honor quote colors and semantic alerts. Only surrounds change for authored HTML, PDF, Office, media and Monaco. Chrome never consumes reading roles. Text contrast ≥4.5:1; theme changes preserve scroll/focus and DOM.

## Conversation tables

Keep authorized refs in cells; render deduped rich previews below each table at conversation width. Resize retains owner. Resolve message links from conversation directory, document links from source document, without new authority.

## HTML

Case-insensitive HTML/HTM/XHTML uses opaque allow-scripts/allow-pointer-lock/no-referrer iframe in every host/attachments,never shell DOM/auth navigation. Existing placement reuses same file. Fill reading area/internal scroll,inactive frame inert to all input,unrelated updates retain document. Revision-fenced load opportunities prove presentation,not idle;pending feedback delays only notice. Loaded tabs don't reload,replacement fences messages/links. Pause inactive media,no autoplay/forced canvas suspension on return. Preserve CSP/size,attachment snapshots2MiB/read-only/no live reread.

Floe owns gesture-activated pointer lock/private bootstrap. Inactive/blur/minimize releases (including Desktop backgroundThrottling=false),return needs fresh gesture. First Escape releases before Find/window. Localized3s opaque hint moves no content;retain iframe/game. Existing source edit still requires write.

## PPTX

Lazy published Floe/pptx loads only slides,opens directly,warning only for actual disabled/incomplete content. Distribute original licenses/ECMA/dependency/MPL source.

# Boundaries

[Window actions](file-preview-window-actions.md) owns draft/close. Forged/sibling/synthetic/retired messages grant no actions;navigation grants no adjacent assets/editor. Preserve attachment/edit/wheel boundaries.

# Evidence

November13 production HtmlPreviewPane,Floe0.101.23/Chromium/Electron45.1 private3D fixture passed real lock/camera/Escape/visibility/minimize/retention/cleanup;not full Flower or latency. check-office-preview covers offline formats/search/sheets/nativePDF,not Office/installer parity. Private workbook reproduced ExcelJS4.4 comment crash but unchanged4visible sheets rendered via OOXML;generated fixture covers comments/hidden sheets/merges/literal IDs/cache/BA301. Git retains fixture hashes;private bytes excluded.
