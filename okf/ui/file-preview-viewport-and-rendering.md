---
type: UI Contract
title: File preview rendering, formats and viewport
tags: [ui, files, preview, viewport, rendering]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Product owns source/authority/modes; released renderers own parsing/layout. More/headerless Find is a bounded overlay without viewport movement. Active-document keyboard/menu/content share ownership and restore focus. Local errors retain original bytes/Retry; switching themes,documents or windows never silently changes permissions.

# Contract

## Viewport and formats

[Floating layers](env-app-floating-layer-order.md) clamp title/close/toolbar with local scroll. Fit uses local CSS extent minus padding/scrollbar,not Workbench transform. Native PDF/contained images/shrinkable attachments;lazy Floe PDF owns layers/CSS,one fenced PDF/PPTX renderer/page.

Find: localized More/Mod+F for text/code/Markdown/PDF/DOCX/PPTX/HTML/sheets/delimited,not media. Published text search owns literal case-insensitive matches/count/navigation/Enter/Shift+Enter/Escape;CSS highlights preserve nodes/selection,scroll owner only,exclude controls/line numbers. Active document owns header/theme;replacement resets query,inactive loses authority,Escape precedes window. Markdown hides controls without reflow;Monaco native overlay/inactive paint upstream,no host patch. PDF/sheets engine search,PPTX all-slide indexes without mounting,HTML private channel,DOCX ranges,CSV rebind same action.

Official @silurus/ooxml0.89.7 lazily consumes copied XLSX/CSV/TSV via XlsxWorkbook.load/metadata/getWorksheet/XlsxSheetViewer.fromWorkbook;read before activation,enumerate visible sheets only. Upstream styles/merges/formula cache/comments,no ExcelJS or200×50cap;legacy XLS/DOC/PPT excluded. One toolbar sheet/value/zoom/info,Find in More;published mask/floating Escape preserves focus. findNext/setSelection/matchIndex/total authoritative,blue selection differs amber search. Serialize/fence query/sheet/file. CSV table/source/encoding retains zero/long-ID/formula-like literals,editing/truncation requires source,encoding table only.

Bounds20MiB/100000rows/1M cells/64MiBUTF8/128MiBJSON;disable GoogleFonts/hyperlinks,comments XLSX only,resize excludes transform. Destroy viewer before workbook,fence late promises without clearing errors. DOCX off-DOM identity commit,PPTX upstream navigation/warnings. Original-author releases/no vendor/fallback/model rewrite;Office fidelity differs,Word math repair upstream. Verify licenses/graph-router/XLSX WASM hashes against installed bytes,unknown rejects;build size is not installer size.

Contents starts closed in retained right drawer,jump closes/replacement resets/no headings disables;main sidebar retained. Floe/Pele diagrams own theme/lifetime. Semantic text/title>=4.5contrast,dark hue floor,selection/forced colors;theme cannot remount or move scroll/focus.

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
