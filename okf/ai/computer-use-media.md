---
type: Media Contract
title: Computer use media and visual requests
tags: [ai, computer-use, media, attachments]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Redeven owns authorized screenshots; Floret owns history/preparation. Durable frames and ephemeral samples have separate
lifetimes; tool success does not prove delivery. Each controller holds one model anchor. Viewer sampling cannot replace it. Changed target, document, viewport, bounds or observed native accessibility state rejects stale input.

# Contract

[Image reads](image-read-and-retention.md) share immutable computer:// storage and retention. Reject changed, missing or unauthorized bytes. Never fetch arbitrary URLs. Safe results include target, location, summary and safety. Semantic/script images require explicit requests.

Floret PrepareModelImage covers uploads, reads, crops, browser/native screenshots, MCP, summaries and replay. Use JPEG 85, longest side ≤2560px without enlargement, PNG for alpha, EXIF orientation and ICC. Smaller originals may remain unchanged. Preserve fitting animations byte-for-byte and reject oversized ones. Keep original bytes, hashes, locators and visible history. Report both dimensions and sizes. Crop originals for detail.

Prepare before estimation and freezing. Retry exact bytes. Desktop RPC validates metadata to prevent recompression. Resolve each occurrence afresh. Reuse one bounded conversion per run adapter for matching digest and MIME only. Encoding revisions invalidate provider state. Never persist derivatives.

Flower and remote DTOs cap JSON/base64 at 32 MiB independently of provider and tokens. Services render finals. Preserve actual, limit and stage for media errors through RPC and canonical projection. Since Floret v7.94.0 aggregate count or byte failures permit history compaction even at low token use. Invalid individual media and dimension failures are terminal. Distinguish token overflow. Show numbers and input/model guidance without secrets or unchanged Retry.

## Screenshot coordinates
frame_geometry binds computer://, original and model_image dimensions plus browser CSS visual viewport scale/offset. Handles use model_pixels with frame and document_id or a transient native window anchor. Browser image_pixels means original units. Default CSS and native window units stay unchanged. Arbitrary crops and full pages confer no mapping. Input and takeover invalidate anchors. Prefer semantic locators for moving controls. Last attachment supplies after_frame.

# Boundaries

The viewer owns no authorization/lifecycle/private takeover pixels. Both hosts
share paths, not authentication. Fixtures do not establish product qualification.

# Evidence

- [Preparation](../../internal/ai/model_image_preparation.go)
- [Image ingress and RPC tests](../../internal/ai/model_image_coverage_test.go)
