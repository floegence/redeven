---
type: AI Resource Contract
title: Redi attachment resources
tags: [ai, flower, attachments, storage, security]
lifecycle: contract
reviewed_at: "2026-12-08"
---
# Summary

Redeven owns authenticated bytes, metadata, quotas and retention. Floret owns turn membership. Upload once and submit opaque attachment_id regardless of model or tools. Keep recognized text/image/PDF types and preserve other files (including Office and non-UTF-8) by name and bytes as application/octet-stream.

# Contract

## Identity and provider preparation

Product v1 records generated ID, authenticated owner hash, private relative name, sanitized type, size, SHA-256, optional strict UTF-8 counts, source, staging, idempotency and claims. Floret owns content-addressed ResourceRef. Render `attachment://v1/<attachment-id>/<encoded-name>`. Check owner, staging, count and size. Long paste requires strict UTF-8 text/plain.

Preserve attachments across model changes. Recheck descriptors and digest before rendering. Send native content where supported, otherwise let the model act within grants on the owning message/result’s manifest (`name`, `media_type`, `size_bytes`, `locator`, `content_included:false`, `content_trust:untrusted`).

## Reads and copies

Check Floret ItemPage membership (50 items, 128-byte previews) without subscriptions or full history. Pin initial `AncestorLeafID` through appends. Reject path replacement. Keep metadata-only handles and distinct v7.51.1 user/tool descriptors. Verify bounded snapshots once per cancellable read, download or copy. Reject corruption.

`attachment_materialize` requires current execution, membership, RWX, write policy and valid image locators. Stream 32 KiB chunks to a unique regular scratch file. Verify size/hash, remove failed stages and return only work path. Never overwrite.

## Lifetime

Keep sent previews in memory until authorized decode, eviction or disposal. Staging claims last until owner release or expiry. Receipts scope reads to turns. Private reads bind parent and child. Retry thumbnail HTTP 503 twice before manual read.

Canonical refs survive scratch cleanup, restart, compaction and ancestor deletion for rematerialization. Fork inherits cut refs and separately copies current scratch. Publish settings/claims atomically. Files uses authorized pages. Count inactive and queued refs before deletion. Preserve external deliveries. Exclude scratch from backups.

# Boundaries

Confine staging authority to in-memory `Upload-Staging-Capability`. Preserve through proxy and Floe browser policies on local HTTP, TLS, private bridge and remote links. Exclude capabilities from URLs/context and bytes/URL identity from turn JSON.

No Floret store access, migration, duplicate ordering, exposed paths or client-defined owners. Claims and locators grant no reads.

# Evidence

- `redeven:internal/ai/threadstore/schema.go` - Product v1 staging and claims.
- `redeven:internal/ai/threadstore/uploads.go` - Source.
- [Manifest preparation](../../internal/ai/attachment_manifest_test.go), [page authority](../../internal/ai/floret_attachment_authority_test.go) and [append during materialization](../../internal/ai/conversation_files_regression_test.go)
