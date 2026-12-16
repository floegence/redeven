---
type: UI Contract
title: Flower inline media
tags: [flower, media, preview, security]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Flower uses published Floe components for canonical images, screenshots, audio, video and isolated HTML. Reserve compact HTML actions above content, keeping source, More and insets clear. Require readiness and authorization for file and floating views. Recover preview failures locally.

# Contract

## Authoring and interaction

Embed via `![Title](source)`. Keep ordinary SVG links as files, adjacent PNG independent and Markdown placement intact. Preview remote links only in completed link-only paragraphs. Retain ready media across updates, cancel stale context loads and offer Retry/authorized source on decode failure. Only `html preview` accepts fragments. Plain `html` requires complete doctype/html.

Fill assistant width for HTML, video, tables and single images. Group initially complete standalone pictures (including local) across whitespace or one ·, •, | or ｜, hiding only the separator. Stack below 41rem, else pair with odd remainder full-width. Preserve live layout through append/publication and all intervening Markdown. Put captions, folders and preview below images. Only pixels trigger pointer preview. Keep audio, tool/user/queue thumbnails and task icons compact.

Preallocate actions and canvas. Pin dimensions in bounded surface memory using validated public frames/decoded snapshots matching thread, target and digest. Default to 16:9 (pairs 4:3). Never infer from paths, fetch metadata on mount or resize on decode. Contain within 72vh/48rem without upscaling. Cap local and unknown paired previews at 20rem. Reserve 6rem for small known image errors. Keep following text stable through load/failure/retry. [Reading layout](flower-streaming-stability.md) owns scroll.

## Request lifecycle and thread ownership

Resolve against source thread/document directory. Encode literal #, % and : in paths. Pass `#L42`, `#L42C3` and `#L42-L48` only to viewers, repositioning reused files. Parse `:line[:column]` only after typed missing-file on exact path. Desktop requires authorized bounded UTF-8. Separate task file and attachment authority.

Display published headings. Hover/focus/disclosure fetch revision-bound refs only. Authorize exact published tool item in one bounded lookup. Expand admitted image, float from thumbnail and read current bytes on file open. Confirm files and folders separately. Desktop shares preview and read-only folder navigation. Share one Markdown/Activity entry per rendered thread without parent cwd. Close/Escape restores connected trigger unless composer/navigation took focus.

## Resource and document boundaries

Read authorized SVG once via `/api/fs/file?preview=1` ≤512 KiB. Allow static text, markers, internal fragments and flat styles. Reject scripts, handlers, external refs, XML base, CSS escapes, animation and foreign content. Keep icons stricter. Desktop requires complete bytes, nosniff and sandbox CSP. Use non-navigable Blob images. Env links open authorized viewer.

Fetch inert HTML via `preview=1&inline=1`. Render ≤2 MiB automatically. Through 20 MiB show `html_preview_deferred` size only with localized Open, rechecking ownership for [full preview](file-preview-viewport-and-rendering.md#html). Above return `html_preview_too_large`. Fences have separate limits. Localize terminal errors and retry transients. Offer folders only for confirmed oversized HTML/SVG or unsupported SVG. Missing, denied or mismatched files grant nothing.

# Boundaries

Display canonical Floret messages without changing storage, lifecycle or API.

# Evidence

- [Desktop and narrow actions, focus, retention and geometry](../../internal/envapp/ui_src/src/ui/FlowerSurface.richMedia.browser.test.tsx)
- [Markdown integration](../../internal/flower_ui/src/chat/markdown/FlowerMarkdownBlock.tsx)
