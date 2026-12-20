---
type: UI Contract
title: Redi latest user message editing
tags: [flower, composer, revisions, history]
lifecycle: contract
reviewed_at: "2026-12-19"
---
# Summary

Edit the latest eligible user message in place. Opening only reads. Send creates an immutable same-thread replacement with inspectable originals. Floret owns history and admission. Redeven authorizes transport and resources, isolates drafts and retains unresolved command identity.

# Contract

## Interaction and reading position

Replace only the eligible row with full text/resources. Preserve composer draft and selection. Route refs to last focused editor. Scope previews/uploads by session. Cancel releases edit staging only and restores focus. Share input/IME, 44px touch targets and 120ms opacity-only entry, static during reduced motion/direct manipulation.

Enter reading before replacing trigger. Focus synchronously. Stay mounted through previews/history and preserve extent during zero-height autosize. Correct existing scroll owner before paint within 1 CSS px. Avoid height animation and release follow. Only Send freezes, validates generation/source/fingerprint, gracefully stops exact running source, revalidates and replaces. Enter cannot answer old input. Keep slash literal. Block IME submission and recall overwrite. Inspect versions read-only. Use restores unsent. Reveal exact draft via bounded history. Hide Edit when read-only.

On Send, the [viewport](flower-streaming-stability.md#shared-conversation-presentation) holds the edited row's position until both acceptance and publication of the exact replacement as the latest user message, in either order. Anchor that row and use the shared Latest action for tool-first and text-first replies. Join the initial process read before requesting a missing tail page. Cap animation progress at 24 ms per frame and honor reduced motion.

While waiting, resolve wheel input against real travel before moving the viewport. Reading, selecting transcript text, changing thread or replacing the viewport revokes the pending return. Clearing a selection cannot revive it. Recheck ownership after asynchronous reads and retries. Apply this to main, private and embedded editors. Keep read-only hosts read-only.

## Canonical admission and transport

Published `runtime.ThreadMessageEditor` (Floret v7.111.3+) takes thread/source/expected complete input/immutable key. Floret checks eligibility/stop and atomically appends revision boundary, turn marker and replacement. Preserve original bytes. New TurnID/RunID and lineage exclude superseded output. No text matching. Steering, Goal input, unknown effects, host work and children can block. No rollback, replay, child cancel or older fallback. Reads/restart/Fork retain Goal/Todo/queue/usage and deleted-Goal suppression. Fence post-Stop admission during shutdown. Floret owns 37→38/logical 12→13. Fork grants no ancestor revision access. Provider-context v12 retains compatible prefix/fixtures, resets changed interruption context and shares no new fragments across forks.

`GET /_redeven_proxy/api/ai/threads/:id/message-edit` returns complete draft/fingerprint/generation; `revision_request_key` selects history. Strict POST binds source/generation/stop/restored key and edited content. Env HTTP/Desktop IPC recheck interactive RWX; allowlist exact Desktop method/query. Retain only original/restored resource IDs; stage new via headers/IPC, never body credentials. Preserve exact text, exclude runtime facts/locators/secrets/context. Lookup before replay resource preparation. Exact repeat ACKs; changed payload/source/generation conflicts. Refresh never gates admission.

## Reads and failures

Offer Edit on latest eligible root/private input and Previous version on replacements. Omit both for read-only, unsent or unsupported rows. During same-transcript catch-up preserve position beside time, contrast and focus while busy. Disable reads and opening even on hover. `FlowerSurface.replyLoading.browser.test.tsx` checks fast and slow refreshes.

Focus, pointer and activation share one canonical read per transcript. Never prefetch on mount, scroll or selection. Open only returned item synchronously when prepared. IDs confer no authority. Cancel and invalidate prepared reads on host, selection, eligibility or access change. Require creator-bound parent/child route for all private edits and inspection.

Retain rejected draft/error. Freeze payload/key on lost receipt or 5xx. Retry explicitly once per activation with exact command. Never discard uncertainty via rekey, cancel or resource removal. Retain vanished source for display until ACK or explicit post-rejection cancel only. Exclude from history, model and read authority. Browser drafts never resubmit on restart.

# Boundaries

Fork separately. Exclude older edits, undo, branch-tree composer, tool replay and Goal/queue changes. Git retains pinned Codex/OpenCode/DeepSeek cancellation and atomic revision comparisons.

# Evidence

`internal/ai/message_edit{,_test}.go`, `server_ai_message_edit_test.go`, `FlowerMessageEditor.tsx` and `FlowerSurface.messageEdit.browser.test.tsx` cover canonical/HTTP admission, exact retries/resources, independent inputs, first-frame readiness, bounded reads and frame-by-frame anchors. Adapter/IPC allowlist tests cover both hosts. See [submission](flower-turn-launcher.md) and [long-thread qualification](../operations/flower-long-thread-gate.md).
