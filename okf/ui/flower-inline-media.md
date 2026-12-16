---
type: UI Contract
title: Flower inline media
tags: [flower, media, preview, security]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Flower uses released Floe components for canonical images, screenshots, audio, video and isolated HTML. Reserve a compact action row above HTML. Enable authorized file and floating views only when ready. Keep source, More and insets clear of content.

# Contract

## Authoring and interaction

Use `![Title](source)` for media. Only image syntax embeds local SVG. Keep ordinary SVG links as files everywhere and adjacent PNG independent. Preserve Markdown placement. Remote links preview only in completed link-only paragraphs. Ready content survives routine updates. Cancel stale loads on context changes. Offer Retry and authorized source on decode failure. Only `html preview` accepts fragments. Plain `html` requires a complete doctype/html document.

HTML, video, tables and single images fill the assistant column. Initially completed standalone pictures, including local previews, group across whitespace or one plain ·, •, | or ｜. Hide just the separator. Stack below 41rem, otherwise pair with a full-width odd remainder. Preserve live layout on append/publication and leave prose, code, lists and tables intact. Keep caption, folder and preview below each image. Only pixels trigger pointer preview. Keep audio, tool/user/queue thumbnails and task icons compact.

Reserve actions and canvas before loading. Pin dimensions in bounded surface memory from validated public frames or decoded snapshots matching thread, target and digest. Unknown stays 16:9 (pairs 4:3). Never infer from paths, fetch metadata on mount or resize on decode. Contain without upscaling within 72vh/48rem. Cap local and unknown paired previews at 20rem. Allow 6rem for errors on small known images. Keep the next paragraph stable through loads, failures and retries. [Reading layout](flower-streaming-stability.md) owns scrolling.

## Request lifecycle and thread ownership

Resolve from the originating thread or document directory. Encode literal #, % and : in paths. Pass locations (`#L42`, `#L42C3`, `#L42-L48`) only to viewers and reposition reused files. Parse legacy `:line[:column]` only after typed missing-file for the exact path. Desktop reads authorized bounded UTF-8. Task files and attachments retain separate authority.

Published headings supply display facts. Hover, focus or disclosure may fetch revision-bound target refs only. Authorize the exact published tool item in one bounded lookup. Expansion loads the admitted image, thumbnail opens floating preview and file opens current bytes. Confirm each file and folder independently. Desktop shares preview and read-only folder navigation. Share one Markdown/Activity entry per rendered thread. Never inherit parent cwd. Restore connected window trigger on close/Escape without stealing composer or navigation focus.

## Resource and document boundaries

Read authorized SVG once via `/api/fs/file?preview=1` up to 512 KiB. Allow static text, markers, internal fragments and flat styles. Reject scripts, handlers, external refs, XML base, CSS escapes, animation and foreign content. Keep icons stricter. Desktop requires complete bytes, nosniff and sandbox CSP. Use Blob images. Disable SVG navigation. Env links open authorized viewer.

Fetch inert HTML with `preview=1&inline=1`. Render ≤2 MiB automatically. Through 20 MiB, `html_preview_deferred` supplies size only. Show size and localized Open, rechecking ownership for [full preview](file-preview-viewport-and-rendering.md#html). Above that return `html_preview_too_large`. Fences have separate limits. Localize terminal errors and retry transient failures. Offer folder only for confirmed oversized HTML/SVG or unsupported SVG. Missing, denied or mismatched files grant nothing.

# Boundaries

Canonical Floret messages own display. Preview failures stay local. No durable message, lifecycle or Floret API changes.

# Evidence

- [Desktop and narrow actions, focus, retention and geometry](../../internal/envapp/ui_src/src/ui/FlowerSurface.richMedia.browser.test.tsx)
- [Markdown integration](../../internal/flower_ui/src/chat/markdown/FlowerMarkdownBlock.tsx)
