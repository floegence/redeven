---
type: Execution Contract
title: Computer source detail and continuation reads
tags: [ai, computer-use, scripts, sources]
lifecycle: contract
reviewed_at: "2026-11-04"
---
# Summary

Source reads reach original AX/DOM fields and descendants beyond bounded trees. [Read validation](computer-script-read-contract.md) governs permissions, privacy and publication. Read child refs before distant pages. Details grant no new target authority.

# Contract

`locator.source()` lists browser AX/DOM fields or native AX attributes, actions and parameterized ranges. Preserve guest roles. Page text/JSON by Unicode code point (offset, total, truncation, content-bound cursor) and ≤200 child refs by item/offset/total. Separate empty, unavailable and unsupported. Source change, detachment or window replacement invalidates continuations.

Include hidden/offscreen DOM and URL query/fragment without credentials. Protect password/OTP subtrees through closed shadow roots. Keep ignored and DOM-less AX `child_refs` read-only in the same bounded table. Verify AX/document independently of actionability. Anchor DOM-less privacy to ancestors. Resolve every child or fail.

Browser source, text, attribute, geometry, selection and node reads include page `document_id` and exact `frame_id`/`frame_document_id` per cross-frame query item or table.

# Boundaries

Loaded facts cannot establish readiness or unseen content. No extra iframe, filesystem, clipboard, app or input authority.

# Evidence

Browser detail/complete-interaction tests, native SourceReadsTests and [qualification](computer-use-qualification.md).
