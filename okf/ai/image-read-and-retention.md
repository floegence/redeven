---
type: AI Media Contract
title: Direct image reading and tool media retention
tags: [ai, tools, images, media, security]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

`image_read` returns native images from authorized files/snapshots without browsers, servers or Base64 JSON. Preserve file refs. One in-process media gate protects writes and the complete canonical inventory through deletion under Floret’s retention contract.

# Contract

- Choose `file_path` (optional device) or immutable `media:v1` from a full read. Reauthorize snapshots without reopening files or accepting `target_id`. Require image capability, CanRead, filesystem scope and ToolTargetPolicy. Never substitute devices.
- Report `width`, `height`, `size_bytes` and limits (16384 pixels/side, 32 MP, 10 MiB/file or crop, 16 MiB/Computer snapshot).
- Crop either verified source once at in-bounds integer pixels without clipping/resizing. Save selected PNG and `source_crop` only. Retain original locator. Distinguish source conflict from bad rectangle in `INVALID_ARGUMENTS`.
- Follow [model preparation](computer-use-media.md). Distinguish CSS coordinates and image pixels. No durable derivative cache.
- Floret keeps all images in ordered summary batches and current user images exact. On token/JSON overflow shrink the same pending batch or fail if indivisible. Text models retain images and [verified metadata/locators](flower-attachment-resources.md) without claiming visual access.
- `toolMediaStore` keeps computer images/keyframes immutable across changes, Retry, restart, Fork and compaction. Reread/hash each access. Reuse dimensions/pixel checks only for the last matching in-memory ref. Check preview ownership and canonical membership directly. Keep Markdown images.

## Maintenance and interactive writes

One worker coalesces startup, periodic and deletion scans. Reuse active/deferred scans except after deletion. Skip busy gates or queued writers. Foreground admission defers/interrupts collection until settlement. Yield to Activity. Interactive writes cancel maintenance and wait cancellably. Floret paces global scans outside transactions without timed restart. Budget uploads separately.

Delete only after complete successful inventory under write gate. Cache one path-set digest and bounded journal owners in memory after idle collection. Skip only for identical survivors with ready published immutable journals. Reinventory on changes, missing hints/owners or restart. Hints grant no reads.

# Boundaries

No storage migration, Floret-table access, second membership ledger, detached scans, speculative unlock or input replay.

# Evidence

- [Provider round trip](../../internal/ai/image_delivery_integration_test.go) checks both sources across a same-path replacement.
- [Image tool](../../internal/ai/image_read.go)
- [Canonical resolver](../../internal/ai/canonical_image.go)
