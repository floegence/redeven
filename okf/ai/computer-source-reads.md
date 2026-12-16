---
type: Execution Contract
title: Computer source detail and continuation reads
tags: [ai, computer-use, scripts, sources]
lifecycle: contract
reviewed_at: "2026-11-04"
---
# Summary

Source reads make original AX/DOM fields and descendants reachable beyond the
bounded default tree. [Read validation](computer-script-read-contract.md) owns
permissions, privacy and final publication. Source details grant no new target authority. Read bounded child refs before requesting distant pages.

# Contract

`locator.source()` lists browser AX/DOM fields or native AX attributes, actions and parameterized ranges. Preserve roles through guest projection. Page text/JSON by Unicode code point (offset, total, truncation, content-bound cursor) and child refs by items/offset/total (≤200). Distinguish empty, unavailable and unsupported. Invalidate stale continuations on source change, node detachment or window replacement.

Include hidden/offscreen DOM and URL query/fragment without credentials. Protect password/OTP subtrees through closed shadow roots. Keep ignored and DOM-less AX `child_refs` read-only in the same bounded table. Verify AX/document identity independently of actionability and anchor privacy to ancestors for DOM-less records. Resolve every child or fail. Read refs before paging far ahead.

Browser source, text, attribute, geometry, selection and node reads carry page `document_id` and exact `frame_id`/`frame_document_id`. Repeat provenance per cross-frame query item, once per table.

# Boundaries

Loaded facts prove neither readiness nor unseen content. No extra iframe, filesystem, clipboard, app or input authority.

# Evidence

Browser detail/complete-interaction tests, native SourceReadsTests and the
[qualification contract](computer-use-qualification.md) cover these paths.
