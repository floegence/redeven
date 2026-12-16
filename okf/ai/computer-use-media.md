---
type: Media Contract
title: Computer use media and visual requests
tags: [ai, computer-use, media, attachments]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Redeven authorizes screenshots. Floret owns history/preparation. Viewer samples cannot replace a controller’s single model anchor. Reject stale input on target, document, viewport, bounds or observed native accessibility change. Verify delivery independently of tool success.

# Contract

[Image reads](image-read-and-retention.md) share immutable `computer://` retention. Reject arbitrary URLs and missing, changed or unauthorized bytes. Return safe target, location, summary and safety. Require explicit semantic/script image requests.

Run Floret PrepareModelImage before estimation/freeze across uploads, reads, crops, screenshots, MCP, summaries and replay. JPEG 85, longest side ≤2560 px, no enlargement. Support alpha via PNG, EXIF orientation and ICC. Keep fitting animations exact and reject larger ones. Small originals may pass through. Preserve originals, hashes, locators and history. Report both sizes/dimensions. Crop originals.

Resolve each occurrence. Cache one conversion per run adapter by digest/MIME, never persist. Retry exact bytes. Desktop RPC checks metadata against recompression. Encoding changes invalidate provider state.

Cap Flower and remote DTO JSON/Base64 at 32 MiB independently of provider/token budgets. Services render finals. Preserve actual, limit and stage through RPC/projection. Show input/model guidance without secrets or unchanged Retry. Floret v7.94.0 allows compaction on aggregate count/byte overflow even at low tokens. Individual media and dimension errors are terminal.

## Screenshot coordinates
`frame_geometry` binds `computer://`, original and `model_image` sizes and browser CSS viewport scale/offset. Use `model_pixels` with frame and `document_id` or transient native window anchor. Browser `image_pixels` uses originals. Keep CSS/native defaults. No crop or full-page mapping. Input/takeover invalidates anchors. Prefer semantic locators for movement. Last attachment supplies `after_frame`.

# Boundaries

The viewer owns no authorization/lifecycle/private takeover pixels. Both hosts
share paths, not authentication. Fixtures do not establish product qualification.

# Evidence

- [Preparation](../../internal/ai/model_image_preparation.go)
- [Image ingress and RPC tests](../../internal/ai/model_image_coverage_test.go)
