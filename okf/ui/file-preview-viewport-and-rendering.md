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

[Floating layers](env-app-floating-layer-order.md) clamp title/actions with local scroll. Fit uses local CSS extent minus padding/scrollbar, not canvas transform. Lazy Floe PDF owns native layers and CSS; fence one PDF/PPTX renderer per page. Images/attachments shrink to fit. In the image viewer, Fit to window centers the whole image without scrollbars, including at fractional viewport sizes. Actual size and manual zoom allow scrolling to every edge when the image is larger than the viewport.

Localized More/Mod+F searches text, code, Markdown, PDF, DOCX, PPTX, HTML and sheets/delimited, not media. Published search owns literal case-insensitive counts/navigation, Enter/Shift+Enter/Escape and highlights without replacing nodes or selecting controls/line numbers. Active document owns search/header/theme; replacement resets, Escape precedes window. Markdown hides controls without reflow. Use native Monaco/PDF/sheet search, PPTX all-slide index, private HTML channel, DOCX ranges and same CSV action.

Lazy `@silurus/ooxml` 0.89.7 opens copied XLSX/CSV/TSV via XlsxWorkbook.load/metadata/getWorksheet and XlsxSheetViewer.fromWorkbook. List only visible sheets; upstream owns styles/merges/cache/comments, no ExcelJS, 200×50 cap or legacy XLS/DOC/PPT. One sheet/value/zoom/info toolbar, Find in More; published mask/Escape preserves focus. `findNext`/`setSelection`/`matchIndex`/`total` authoritative; blue selection vs amber match. Fence/serialize query/sheet/file. CSV table/source/encoding preserves zeros, long IDs and formula literals; edit/truncated content uses source and encoding stays table-only.

Cap 20 MiB, 100,000 rows, 1M cells, 64 MiB UTF-8 and 128 MiB JSON. Disable GoogleFonts and links; comments XLSX only. Resize excludes transforms. Destroy viewer before workbook and keep errors through disposal. DOCX commits off-DOM by identity; PPTX owns navigation/warnings. No vendoring/fallback/model rewrite. Upstream owns Word math. Verify installed license/router/XLSX WASM hashes; unknown rejects and build size is not installer size.

Right Contents drawer starts closed, closes on jump, resets on document change and disables without headings. Keep main sidebar. Floe/Pele own diagrams. Semantic text/title >=4.5 contrast with dark hue floor and forced-color selection; theme cannot remount or move scroll/focus.

The file preview canvas is flat across floating, Workbench and standalone hosts. Its background and product-rendered reading text default to the shell background and foreground, not the raised window material. Portable theme parts `file-preview-background` and `file-preview-foreground` override these roles independently. Markdown margins share the reading background. Ordinary block quotes honor published quote colors when present; Markdown alerts retain their semantic colors. Only the surrounding canvas changes for media and authored pages; HTML, PDF, Office and Monaco retain their own content colors. Window chrome and other floating tools do not consume reading roles.

## Conversation tables

Flower keeps authorized file references in Markdown table cells and places their rich previews below the table at conversation width. Identical media references within a table share one preview. Table columns never constrain document/toolbar width; resizing retains the preview owner. Message links resolve once from the conversation directory; document-internal links resolve from their source document. Source authorization, sandboxing and host file-opening actions remain unchanged.

## HTML

Case-insensitive HTML/HTM/XHTML uses opaque allow-scripts/allow-pointer-lock/no-referrer iframe in every host/attachments,never shell DOM/auth navigation. Existing placement reuses same file. Fill reading area/internal scroll,inactive frame inert to all input,unrelated updates retain document. Revision-fenced load opportunities prove presentation,not idle;pending feedback delays only notice. Loaded tabs don't reload,replacement fences messages/links. Pause inactive media,no autoplay/forced canvas suspension on return. Preserve CSP/size,attachment snapshots2MiB/read-only/no live reread.

Floe owns gesture-activated pointer lock/private bootstrap. Inactive/blur/minimize releases (including Desktop backgroundThrottling=false),return needs fresh gesture. First Escape releases before Find/window. Localized3s opaque hint moves no content;retain iframe/game. Existing source edit still requires write.

## PPTX

Lazy published Floe/pptx loads only slides,opens directly,warning only for actual disabled/incomplete content. Distribute original licenses/ECMA/dependency/MPL source.

# Boundaries

[Window actions](file-preview-window-actions.md) owns draft/close. Forged/sibling/synthetic/retired messages grant no actions;navigation grants no adjacent assets/editor. Preserve attachment/edit/wheel boundaries.

# Evidence

November13 production HtmlPreviewPane,Floe0.101.23/Chromium/Electron45.1 private3D fixture passed real lock/camera/Escape/visibility/minimize/retention/cleanup;not full Flower or latency. check-office-preview covers offline formats/search/sheets/nativePDF,not Office/installer parity. Private workbook reproduced ExcelJS4.4 comment crash but unchanged4visible sheets rendered via OOXML;generated fixture covers comments/hidden sheets/merges/literal IDs/cache/BA301. Git retains fixture hashes;private bytes excluded.
