---
type: UI Contract
title: Redi inline media
tags: [flower, media, preview, security]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Redi uses published Floe components for canonical images, screenshots, audio, video and isolated HTML. Reserve compact HTML actions above content, keeping source, More and insets clear. Require readiness and authorization for file and floating views. Recover preview failures locally.

# Contract

## Authoring and interaction

Use `![Title](source)`. Preserve Markdown placement, SVG file links and independent adjacent PNG images. Preview remote links only in completed link-only paragraphs. Retain ready media, cancel stale loads and offer Retry/authorized source on decode failure. Only `html preview` accepts fragments. Plain `html` needs full doctype/html.

HTML, video, tables and single images fill assistant width. Group initially complete standalone pictures across whitespace or one ·, •, | or ｜, hiding only separators. Stack below 41rem, otherwise pair with full-width odd remainder. Preserve live layout and Markdown through publication. Keep caption, folder and preview below. Only pixels trigger pointer preview. Keep audio, tool/user/queue thumbnails and task icons compact.

Reserve actions and canvas. Cache dimensions locally within bounds from public frames/decoded snapshots verified by thread, target and digest. Default 16:9, pairs 4:3. No path inference, mount metadata fetch or decode resize. Contain within 72vh/48rem without upscaling. Cap local and unknown pairs at 20rem. Reserve 6rem for small known errors. Keep text stable through failure/retry. [Reading layout](flower-streaming-stability.md) owns scroll.

## Request lifecycle and thread ownership

Resolve in source thread/document directory. Encode literal #, % and :. Send `#L42`, `#L42C3`, `#L42-L48` only to viewers, repositioning reused files. Parse `:line[:column]` only after typed exact-path miss. Desktop requires authorized bounded UTF-8. Separate task file and attachment rights.

Show published headings. Hover/focus/disclosure fetch revision-bound refs. Authorize exact tool item in one bounded lookup. Expand admitted image, float from thumbnail and read current file on open. Confirm files/folders separately. Desktop shares preview and read-only folder navigation. One Markdown/Activity entry per thread excludes parent cwd. Close/Escape restores connected trigger unless composer/navigation took focus.

## Resource and document boundaries

Read authorized SVG once via `/api/fs/file?preview=1` ≤512 KiB. Allow static text, markers, internal fragments and flat styles. Reject scripts, handlers, external refs, XML base, CSS escapes, animation and foreign content. Use stricter icons. Desktop requires full bytes, nosniff and sandbox CSP. Use non-navigable Blob images. Env opens authorized viewer.

Fetch inert `preview=1&inline=1` HTML. Auto-render ≤2 MiB. Through 20 MiB show only `html_preview_deferred` size and localized Open. Reauthorize [full preview](file-preview-viewport-and-rendering.md#html). Above return `html_preview_too_large`. Limit fences separately. Localize terminal errors and retry transients. Offer folders only for confirmed oversized HTML/SVG or unsupported SVG. Missing, denied or mismatched files grant nothing.

# Boundaries

Display canonical Floret messages without changing storage, lifecycle or API.

# Evidence

- [Desktop and narrow actions, focus, retention and geometry](../../internal/envapp/ui_src/src/ui/FlowerSurface.richMedia.browser.test.tsx)
- [Markdown integration](../../internal/flower_ui/src/chat/markdown/FlowerMarkdownBlock.tsx)
