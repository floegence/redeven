---
type: Media Contract
title: Computer use media and visual requests
tags: [ai, computer-use, media, attachments]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Redeven authorizes screenshots. Floret owns history and preparation. Viewer samples cannot replace the controller’s single model anchor. Reject stale input on target, document, viewport, bounds or observed native accessibility change. Verify delivery independently.

# Contract

[Image reads](image-read-and-retention.md) share immutable `computer://` retention. Reject arbitrary URLs and missing, changed or unauthorized bytes. Return safe target, location, summary and safety. Require explicit semantic/script image requests.

Apply Floret PrepareModelImage before estimation/freeze to uploads, reads, crops, screenshots, MCP, summaries and replay. JPEG 85, longest side ≤2560 px, no enlargement. Support PNG alpha, EXIF orientation and ICC. Preserve fitting animations exactly and reject larger ones. Small originals may pass through. Preserve originals, hashes, locators and history. Report both sizes/dimensions. Crop originals.

Resolve each occurrence. Cache conversions by digest/MIME per run adapter only. Retry exact bytes. Desktop RPC verifies metadata against recompression. Encoding changes invalidate provider state.

Cap Redi and remote DTO JSON/Base64 at 32 MiB independently of provider/token budgets. Services render finals. Preserve actual, limit and stage through RPC/projection. Guide input/model changes without secrets or unchanged Retry. Floret v7.94.0 permits compaction on aggregate count/byte overflow even at low tokens. Individual media/dimension errors remain terminal.

## Screenshot coordinates
`frame_geometry` binds `computer://`, original and `model_image` sizes and CSS viewport scale/offset. Pair `model_pixels` with frame and `document_id` or transient native anchor. Browser `image_pixels` uses originals. Default to CSS/native. Exclude crop/full-page mapping. Input/takeover invalidates anchors. Prefer semantic movement. Last attachment supplies `after_frame`.

# Boundaries

Viewer owns no authorization, lifecycle or private pixels. Hosts authenticate separately. Fixtures cannot qualify products.

# Evidence

- [Preparation](../../internal/ai/model_image_preparation.go)
- [Ingress and RPC](../../internal/ai/model_image_coverage_test.go)
