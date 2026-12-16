---
type: AI Resource Contract
title: Flower attachment resources
tags: [ai, flower, attachments, storage, security]
lifecycle: contract
reviewed_at: "2026-12-08"
---
# Summary

Redeven owns authenticated bytes/metadata/quotas/retention; Floret turn membership. Upload once, submit opaque attachment_id, render attachment://v1 and revalidate provider resources. Admit files independently of model modalities/tools. Preserve recognized text/image/PDF types; other files, including Office and non-UTF-8 documents, keep original bytes/name as application/octet-stream.

# Contract

## Identity and provider preparation

Product v1 stores generated ID, authenticated owner hash, private relative name, sanitized type/size/SHA-256, optional strict UTF-8 counts, source/staging/idempotency and claims. Floret owns content-addressed ResourceRef; UI locator `attachment://v1/<attachment-id>/<encoded-name>` grants nothing. Long paste requires strict UTF-8/text/plain; admission checks owner/staging/count/size, not model MIME allowlist.

Give capable models native content. Otherwise include an untrusted manifest on the owning message/result (`name`, `media_type`, `size_bytes`, `locator`, `content_included:false`, `content_trust:untrusted`). The model chooses authorized handling. Preserve attachments across model switches, rechecking descriptors and digest before rendering.

## Reads and copies

Check membership via Floret ItemPage (50 items, 128-byte previews), pinning first `AncestorLeafID` through appends and rejecting replaced paths. No subscription or full-history read. Handles carry metadata only. Verify exact snapshots once while reading, downloading or materializing. Bound size, support cancellation and reject corruption. Keep Floret v7.51.1 user/tool descriptors distinct.

`attachment_materialize` checks current execution/membership, RWX and write policy. Stream cancellably in 32 KiB chunks to unique regular scratch copy with size/hash validation. Reject invalid image locator; failed stage removed, no overwrite. Return work path only.

## Lifetime

Keep sent image previews in memory until authorized decode, eviction or disposal. The exact staging claim lasts until owner release or expiry. Receipt permits turn-scoped reading. Private reads also bind parent and child. Retry thumbnail HTTP 503 twice, then offer manual read.

Scratch copies are disposable. Canonical refs permit rematerialization after cleanup, restart, compaction or ancestor deletion. Fork inherits cut refs and copies current scratch separately. Publish settings/claims atomically. Files uses authorized pages. Last-reference scans include inactive/queued refs. Preserve external deliveries and exclude scratch from backups.

# Boundaries

Carry staging authority only in the in-memory `Upload-Staging-Capability` header. Preserve it in proxy and Floe browser response policies over local HTTP, TLS, private bridge and remote connections. Keep capabilities out of URLs/context and bytes/URL identity out of turn JSON.

No Floret store access, migration, duplicate ordering, exposed paths or client-defined owners. Claims and locators cannot authorize reads.

# Evidence

- `redeven:internal/ai/threadstore/schema.go` - Product v1 attachment ownership, attempts, claims and neutral staging.

- `redeven:internal/ai/threadstore/uploads.go` - Source.

- [No-native/no-tools provider preparation and historical manifest tests](../../internal/ai/attachment_manifest_test.go).
- [Attachment page authority](../../internal/ai/floret_attachment_authority_test.go) and [real append during historical materialization](../../internal/ai/conversation_files_regression_test.go) cover continuation, path rejection, cancellation and exact bytes.
