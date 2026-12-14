---
type: UI Contract
title: Flower inline media
tags: [flower, media, preview, security]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Shared Flower renders canonical images/video/audio/screenshots/self-contained HTML through released Floe media/isolation. Ready HTML exposes direct authorized file/floating expansion plus source/more in a compact top row. Until ready, expansion is disabled; controls/insets cannot cover content.

# Contract

## Authoring and interaction

`![Title](source)` embeds images, video or audio. A local `[Original](map.svg)` stays a file link in prose, standalone or in tables. Only `![Map](map.svg)` loads the SVG inline. A neighboring PNG keeps its own canvas. Remote prose links stay links; a completed link-only paragraph also previews. Preserve embed/local/table placement. Ready media survives health, labels and ordinary updates; context changes cancel stale loads. Decode failure offers Retry and authorized source, not a bypass. `html preview` accepts fragments; plain `html` previews only a complete doctype/html document.

Assistant HTML, video, tables and single images use reading-column width. On initial completed presentation, group consecutive standalone pictures, including local image previews separated by whitespace or a single plain `·`, `•`, `|` or `｜`. Hide only grouping separators, stack below 41rem of reading space and otherwise pair with a full-width odd remainder. Never regroup a live picture on append or publication. Preserve prose, code, lists and tables. Keep caption, folder and preview together below each image; only the pixels trigger pointer preview. Audio, tool/user/queue thumbnails and task icons stay compact.

Reserve the canvas and action row before resolution. Unknown dimensions use 16:9, or 4:3 in a pair. Cap local previews and unknown-size pairs at 20rem. Only validated public computer frames or decoded snapshots with the same thread, target and digest can supply intrinsic dimensions for a new message. Pin the first choice, including unknown, in bounded surface memory. Never infer dimensions from paths, fetch metadata on mount or resize on decode. Contain without upscaling, cap height at 72vh/48rem and allow 6rem for errors on small known images. Loading, failure and retry preserve the next paragraph. The [reading layout](flower-streaming-stability.md) remains the sole scroll owner.

## Request lifecycle and thread ownership

Local message links bind to the originating thread or document directory. Cite source with `#L42`, `#L42C3` or `#L42-L48`. Only a typed missing-file result permits interpreting a legacy `:line[:column]` suffix after checking the exact filename. Encode literal `#`, `%` and `:` as path data. Filesystem reads take the path and viewers take the location. A later citation reuses the file and moves the viewport. Desktop can display bounded UTF-8 source through its authorized file reader. Task and attachment reads retain their own authority.

Published headings carry display facts. Hover/focus/disclosure can fetch revision-bound target refs, not contents/listings. Image tool expansion loads admitted snapshot; thumbnail opens floating preview. File button opens current filesystem version. Show actions per confirmed file; folder requires independently confirmed target. Desktop uses shared preview/read-only folder picker, allowing navigation and preview. Authorize exact published tool item in one bounded lookup.

One entry per rendered thread serves Markdown/Activity media. No child fallback to parent's cwd. Close/Escape restores only that window's connected trigger, not at expense of composer/navigation focus.

## Resource and document boundaries

`/api/fs/file?preview=1` reads authorized SVG documents once up to 512 KiB. The static document profile admits text, markers, internal fragments and flat presentation styles. It rejects scripts, handlers, external references, XML base, CSS escapes, animation and foreign content. Source icons retain their narrower profile. Desktop accepts complete bounded SVG responses with nosniff and sandbox CSP. Render the returned bytes as a Blob image. Ordinary SVG navigation stays disabled. Env file links open the authorized file viewer.

Local HTML uses the viewer's 2 MiB limit and travels as inert text. Fences have a separate limit. Show localized reasons for terminal file errors and retry transient failures. Only confirmed oversized HTML/SVG or unsupported SVG responses can expose the containing folder on failure. Denied, missing and mismatched files grant no action.

# Boundaries

Canonical Floret messages own display; explicit preview errors do not interrupt chat. No durable message, lifecycle or Floret API change.

# Evidence

- [Inline media browser acceptance](../../internal/envapp/ui_src/src/ui/FlowerSurface.richMedia.browser.test.tsx): direct floating and file preview actions, focus restoration, retained inline state, and content geometry at desktop and narrow widths.

- [Markdown integration](../../internal/flower_ui/src/chat/markdown/FlowerMarkdownBlock.tsx)
