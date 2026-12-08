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

Capable models get native content. Otherwise attach a factual manifest to the owning message/result (`name`, `media_type`, `size_bytes`, `locator`, `content_included:false`, `content_trust:untrusted`), not system instructions, implied parser or tool admission. Model chooses authorized handling. Switching models preserves attachments; verify canonical descriptors/digest and apply the same fallback or native rendering.

## Reads and copies

Revalidate historical membership via public Floret ItemPage (50 items, 128-byte previews). Pin first `AncestorLeafID` across pages; append is fine, replaced path fails. No live subscription/full history or claims-based authority. Handles describe ownership/metadata, not bytes. Verify exact snapshots while materializing/reading provider images/text/downloading, without prehash plus reread. Bound size/cancel; corruption never publishes. Floret v7.51.1 provides canonical user/tool descriptors; keep tool media distinct from uploads.

`attachment_materialize` checks current execution/membership, RWX and write policy. Stream cancellably in 32 KiB chunks to unique regular scratch copy with size/hash validation. Reject invalid image locator; failed stage removed, no overwrite. Return work path only.

## Lifetime

On send, Flower keeps the submitted image in memory for the message preview. The exact staging claim remains readable until its owner releases the scope or the scope expires. A receipt permits the UI to switch to the turn-scoped read. Local preview bytes leave the handoff after the authorized image decodes, on eviction, or when the surface is disposed. Private conversations additionally bind the parent and child before reading the turn attachment. A transient HTTP 503 on a thumbnail read permits two bounded retries. The message card offers a manual read after failure.

Cleanup removes copies, not originals. Canonical refs allow rematerialization after cleanup/restart/compaction/ancestor deletion. Fork inherits only refs in its cut and copies current scratch separately. Settings/claims publish atomically, no second message map. Files uses authorized public pages; last-reference scan includes inactive/queued refs but grants no reads. External deliveries stay put; backups exclude scratch.

# Boundaries

Attachment staging capabilities travel only through `Upload-Staging-Capability`.
Both the server proxy allowlist and Floe's browser response policy explicitly retain
that field across local HTTP, TLS, private bridge and remote connections. The
capability remains in memory; it is never copied into URLs or canonical context.

Redeven does not inspect or migrate Floret storage, persist message ordering, expose a filesystem path, accept a client owner, authorize by locator, or infer canonical membership from its claim table. Neither transport embeds bytes or a URL identity in a turn JSON body.

# Evidence

- `redeven:internal/ai/threadstore/schema.go` - Product v1 attachment ownership, attempts, claims and neutral staging.

- `redeven:internal/ai/threadstore/uploads.go` - Source.

- [No-native/no-tools provider preparation and historical manifest tests](../../internal/ai/attachment_manifest_test.go).
- [Attachment page authority](../../internal/ai/floret_attachment_authority_test.go) and [real append during historical materialization](../../internal/ai/conversation_files_regression_test.go) cover continuation, path rejection, cancellation and exact bytes.
