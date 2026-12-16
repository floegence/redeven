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

- Supply exactly one source. `file_path` reads the current file, optionally on
  an explicit target. Full reads return a `media:v1` locator. Locator reads
  reauthorize that immutable snapshot without reopening the file or accepting `target_id`.
- Every permission mode checks image capability, CanRead, filesystem scope and
  ToolTargetPolicy. Unavailable explicit targets fail without device fallback.
- File reads and crop results retain their 10 MiB bound; Computer snapshots retain
  16 MiB. All reads are bounded to 16384 pixels per side and 32 megapixels. Tool
  guidance discloses these limits and the width/height/size_bytes result fields.
- Both sources accept an in-bounds integer crop in original image pixels. The
  host crops verified bytes once, without resizing or clipping. It saves only
  the PNG selection with `source_crop`. Locator crops preserve the source locator.
  Direct file crops retain no additional full image. Source conflicts and invalid
  rectangles return `INVALID_ARGUMENTS` with distinct reasons.
- Model inputs use [default model preparation](computer-use-media.md). CSS
  coordinates differ from original image pixels. No durable derivative cache exists.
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

- [Provider round trip](../../internal/ai/image_delivery_integration_test.go) checks both sources across a same-path replacement.
- [Image tool](../../internal/ai/image_read.go)
- [Canonical resolver](../../internal/ai/canonical_image.go)
