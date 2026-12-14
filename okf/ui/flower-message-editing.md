---
type: UI Contract
title: Flower latest user message editing
tags: [flower, composer, revisions, history]
lifecycle: contract
reviewed_at: "2026-12-13"
---
# Summary

The latest eligible user message is edited in its original row. Opening is read-only; Send creates an immutable replacement in the same thread. Floret owns history/admission, while Redeven owns authorized transport, resources and independent local drafts. Original versions remain inspectable, and unresolved submissions retain their exact command identity.

# Contract

## Interaction and reading position

Replace only eligible row with complete editable text/resources. Bottom composer retains independent draft/selection. Last focused editor receives refs; key previews by session, never cross-stash uploads. Cancel releases edit staging only and restores focus. Use shared input/IME, 44px touch actions. Entry opacity-only 120ms, static for reduced motion/direct manipulation.

Enter reading before replacing trigger. Focus synchronously; preserve mount through previews/history and extent through zero-height autosize probe. Correct before paint in existing scroll owner, drift ≤1 CSS px. No height animation or follow on release. Only Send freezes and validates generation/source/fingerprint, gracefully stops exact running source, revalidates and replaces. Edit/Cancel do not stop. Enter cannot answer old input; slash literal, IME never submits, recall never overwrites. Inspect versions read-only; Use restores unsent. Reveal exact draft row via bounded history. Follow Latest on acceptance only if navigation/reading unchanged. Omit Edit for read-only.

## Canonical admission and transport

Published `runtime.ThreadMessageEditor` (Floret v7.111.3+) takes thread/source/expected complete input/immutable key. Floret checks eligibility/stop and atomically appends revision boundary, turn marker and replacement. Preserve original bytes. New TurnID/RunID and lineage exclude superseded output. No text matching. Steering, Goal input, unknown effects, host work and children can block. No rollback, replay, child cancel or older fallback. Reads/restart/Fork retain Goal/Todo/queue/usage and deleted-Goal suppression. Fence post-Stop admission during shutdown. Floret owns 37→38/logical 12→13. Fork grants no ancestor revision access. Provider-context v12 retains compatible prefix/fixtures, resets changed interruption context and shares no new fragments across forks.

`GET /_redeven_proxy/api/ai/threads/:id/message-edit` returns complete draft/fingerprint/generation; `revision_request_key` selects history. Strict POST binds source/generation/stop/restored key and edited content. Env HTTP/Desktop IPC recheck interactive RWX; allowlist exact Desktop method/query. Retain only original/restored resource IDs; stage new via headers/IPC, never body credentials. Preserve exact text, exclude runtime facts/locators/secrets/context. Lookup before replay resource preparation. Exact repeat ACKs; changed payload/source/generation conflicts. Refresh never gates admission.

## Reads and failures

While the same transcript catches up after completion, keep the eligible Edit and Previous version buttons mounted, at full contrast and in place beside the timestamp. Mark them busy and unavailable without losing keyboard focus. Neither hover nor activation may read or open an edit during synchronization. This does not grant access: read-only, unsent or unsupported rows still omit the actions. `FlowerSurface.replyLoading.browser.test.tsx` checks both rapid and delayed refreshes.

Use the same inline actions in root and private conversations. The latest displayed user input offers a direct Edit read; a replacement can also offer Previous version. Focus, pointer interaction and activation share one canonical draft request per transcript. Open only for the returned item, synchronously when prepared; never edit another row or infer revision authority from an ID. Mount, scroll and thread selection do not request drafts. Changes of host, selection, eligibility or access invalidate prepared input and cancel pending reads. Private reads, version inspection and submission use the creator-bound parent/child route; never fall back to the root editor.

Rejection keeps draft/error. Lost receipt/5xx freezes payload/key. Each explicit Retry resends exact command once; no hidden retry, rekey, cancel or resource removal to discard uncertainty. If observed source disappears, retain presentation only until ACK or explicit cancel after rejection. Never cache it as history, provide it to model or use it to authorize superseded reads. Browser drafts are not durable operations; restart never resubmits.

# Boundaries

Floret owns immutable revisions; explicit Fork is separate. No arbitrary older edits, effect undo, branch-tree composer, automatic tool replay or Goal/queue redesign. Git retains pinned Codex/OpenCode/DeepSeek comparisons on local cancellation and atomic revision.

# Evidence

`internal/ai/message_edit{,_test}.go`, `server_ai_message_edit_test.go`, `FlowerMessageEditor.tsx` and `FlowerSurface.messageEdit.browser.test.tsx` cover canonical/HTTP admission, exact retries/resources, independent inputs, first-frame readiness, bounded reads and frame-by-frame anchors. Adapter/IPC allowlist tests cover both hosts. See [submission](flower-turn-launcher.md) and [long-thread qualification](../operations/flower-long-thread-gate.md).
