---
type: AI Media Contract
title: Direct image reading and tool media retention
tags: [ai, tools, images, media, security]
lifecycle: contract
reviewed_at: "2026-11-20"
---
# Summary

image_read inspects authorized files/snapshots. File references stay references; results use native
images, not browsers, temporary servers or Base64 result JSON. One in-process media gate protects writes and the complete canonical inventory through deletion, following Floret's published retention contract.

# Contract

- File mode accepts file_path and optional target_id; locator mode requires a
  canonical media:v1 locator, excludes file_path/target_id, and reuses original
  bytes without reopening the source. Default behavior remains unchanged.
- Every permission mode checks image capability, CanRead, filesystem scope and
  ToolTargetPolicy. Unavailable explicit targets fail without device fallback.
- File reads and crop results retain their 10 MiB bound; Computer snapshots retain
  16 MiB. All reads are bounded to 16384 pixels per side and 32 megapixels. Tool
  guidance discloses these limits and the width/height/size_bytes result fields.
- Locator-only crop accepts integer x/y/width/height within original image pixels,
  never clips, and saves a new lossless PNG with source_crop metadata. It uses
  fresh canonical authorization. Image pixels differ from CSS action coordinates.
- image_read stores original snapshots, while every model input (including crops
  and summaries) uses [default model preparation](computer-use-media.md). Original
  locators remain available for detail crops; no durable derivative cache exists.
- Floret preserves every image in ordered summary batches; capacity failures shrink
  the same unconsumed batch. Current user images remain exact. Tokens and JSON bytes have separate
  limits; indivisible overflow fails.
- Switching to a text model preserves all images and presents verified metadata and
  locators through the [attachment manifest](flower-attachment-resources.md), without
  blocking selection or claiming that the model has seen pixels.
- toolMediaStore retains immutable images in computer/keyframes across source
  changes, Retry, restart, Fork and compaction.
- The image snapshot store rereads and hashes the file on every access. It can
  reuse dimensions and full pixel validation for its last matching content
  reference. Restart discards this in-memory result; it never proves membership.
- Previews check ownership/canonical membership directly. Markdown images stay unchanged.

## Maintenance and interactive writes

One lifecycle-owned worker coalesces startup, periodic and deletion requests.
An in-flight or deferred scan covers periodic ticks; a deletion during an active scan still requests a fresh inventory.
It enumerates local candidates under the write gate. After successful idle collection it may keep one in-memory digest of the surviving paths and a bounded set of their canonical journal owners. An identical set needs no collection while all those immutable journals remain published and ready. This check can only retain files: a changed set, missing owner, unavailable hint or restart requires a complete inventory before any deletion. No path digest or readiness result authorizes a read or deletion. An admitted
foreground workload defers collection and can interrupt an existing scan;
settlement wakes deferred work. Runtime activity observations may also yield a
scan, but never authorize deletion. Upload maintenance has a separate budget.
The global scan is paced by Floret outside transactions and may finish during
an uninterrupted idle period without restarting at a fixed wall-time limit.
Maintenance skips a held gate or queued writers. An interactive write cancels a running
maintenance scan and waits for that scan to settle; its own wait honors caller
cancellation. Partial or failed inventory never authorizes deletion. No second
membership ledger, detached scan, speculative unlock or input replay is used.

# Boundaries

No storage migration, Floret-table queries or second media-membership ledger.

# Evidence

- [Image tool](../../internal/ai/image_read.go)
- [Canonical resolver](../../internal/ai/canonical_image.go)
