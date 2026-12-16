---
type: AI Media Contract
title: Direct image reading and tool media retention
tags: [ai, tools, images, media, security]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

image_read inspects authorized files/snapshots. File references stay references; results use native
images, not browsers, temporary servers or Base64 result JSON. One in-process media gate protects writes and the complete canonical inventory through deletion, following Floret's published retention contract.

# Contract

- Choose `file_path` (optional explicit device) or immutable `media:v1` locator from a full read. Reauthorize snapshots without reopening files or accepting `target_id`. All modes check image capability, CanRead, filesystem scope and ToolTargetPolicy. Never substitute devices.
- Disclose `width`, `height`, `size_bytes` and limits of 16384 pixels/side, 32 MP, 10 MiB per file or crop and 16 MiB per Computer snapshot.
- Both sources accept in-bounds integer crops in original pixels. Crop verified bytes once without clipping/resizing. Save only selected PNG and `source_crop`, preserving any original locator. Distinguish source conflict from invalid rectangle in `INVALID_ARGUMENTS`.
- Follow [model preparation](computer-use-media.md). Distinguish CSS coordinates and image pixels. No durable derivative cache.
- Floret keeps all images in ordered summary batches and current user images exact. On token or JSON capacity failure shrink the same unconsumed batch. Fail indivisible overflow. Allow text-model selection, preserving images and [verified metadata and locators](flower-attachment-resources.md) without claiming visual access.
- `toolMediaStore` preserves immutable computer/keyframes across source changes, Retry, restart, Fork and compaction. Reread and hash every access. Reuse dimensions and pixel validation only for the last matching content reference in memory. Previews check ownership and canonical membership directly. Preserve Markdown images.

## Maintenance and interactive writes

One worker coalesces startup, periodic and deletion scans. Ticks reuse active/deferred scans. Deletion during scanning queues fresh inventory. Skip held gate or queued writers. Foreground admission defers or interrupts collection until settlement. Activity can yield scans. Interactive writes cancel maintenance and await settlement with caller cancellation. Pace global scans via Floret outside transactions without fixed wall-time restart. Budget uploads separately.

Enumerate under write gate. After successful idle collection cache one path-set digest and bounded canonical journal owners in memory. Skip collection only for identical survivors whose immutable journals remain published and ready. After changes, missing owners/hints or restart require complete inventory. Hints never authorize reads. Only complete successful inventory under the gate permits deletion.

# Boundaries

No storage migration, Floret-table access, second membership ledger, detached scans, speculative unlock or input replay.

# Evidence

- [Provider round trip](../../internal/ai/image_delivery_integration_test.go) checks both sources across a same-path replacement.
- [Image tool](../../internal/ai/image_read.go)
- [Canonical resolver](../../internal/ai/canonical_image.go)
