---
type: UI Contract
title: Flower inline media
tags: [flower, media, preview, security]
lifecycle: contract
reviewed_at: "2026-11-30"
---
# Summary

Shared Flower renders canonical images/video/audio/screenshots/self-contained HTML through released Floe media/isolation. Ready HTML exposes direct authorized file/floating expansion plus source/more in a compact top row. Until ready, expansion is disabled; controls/insets cannot cover content.

# Contract

## Authoring and interaction
`![Title](source)` displays image/video/audio; preview references are inert placeholders. Ordinary updates/health/labels do not reload ready media; real context changes cancel stale work. An `html preview` fence renders fragments/documents; plain `html` renders only a complete document beginning with doctype and html, leaving snippets as source.

Remote media links in prose stay links; a completed link-only paragraph also gains a preview. Embeds, local files and table previews retain their placement. Decode failure offers Retry and the authorized source link; failed authorization never grants navigation.

Assistant HTML, images and video use the reading column, including table previews and image blocks. Markdown images display directly at their intrinsic proportions within the column width and available screen height. Small images retain their natural size. The caption, containing-folder action and preview action sit beneath the image. Audio, tool/user/queue thumbnails and task icons stay compact. Readers keep independent window bounds.

## Request lifecycle and thread ownership
Published tool headings carry lightweight display facts. Pointer or keyboard interest and disclosure can request the selected revision's file targets. Expanding an image tool asynchronously loads its admitted snapshot. Selecting the thumbnail opens a floating preview. Its containing-folder action uses the separately confirmed filesystem target. Published media authorization checks the exact tool item in one bounded lookup. Multi-file edits expose actions beside each confirmed file.

The file button previews the current filesystem version. Desktop uses the shared preview window and opens the containing directory in a read-only file picker where the reader can navigate and preview another file. Hover and keyboard focus fetch only target references. File contents and directory listings load on activation.

One entry per rendered thread serves Markdown/Activity images. Children without trusted working directory cannot resolve against their parent's directory. Close/Escape restores only closing-window focus to a connected trigger, preserving navigation/composer focus.

## Resource and document boundaries
`/api/fs/file?preview=1` supplies bounded chat previews. SVG previews reuse the existing self-contained vector validator, read at most 512 KiB once, and serve those validated bytes with nosniff, no-store and restrictive sandbox CSP. Scripts, handlers, external resources, XML base, CSS escapes and foreign content remain rejected; non-preview SVG navigation stays unavailable. Released Floe renders the authenticated image blob without a new renderer.

Authorized local HTML files use the file viewer’s 2 MiB byte limit and are served as inert text. Fences keep their separate source limit. A terminal file error replaces Retry with one localized reason; only an authorized oversized file can offer the host’s folder action. Missing, denied or mismatched files grant no actions. Transient failures remain retryable. No durable message/lifecycle or Floret API changes.

# Boundaries

Canonical Floret messages remain the durable display source. Unavailable, forbidden, oversized or mismatched media stays an explicit preview error without interrupting the conversation.

# Evidence

- [Inline media browser acceptance](../../internal/envapp/ui_src/src/ui/FlowerSurface.richMedia.browser.test.tsx): direct floating and file preview actions, focus restoration, retained inline state, and content geometry at desktop and narrow widths.

- [Markdown integration](../../internal/flower_ui/src/chat/markdown/FlowerMarkdownBlock.tsx)
