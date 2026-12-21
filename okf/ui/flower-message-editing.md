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

Replace only the eligible row with full text/resources. Preserve composer draft/selection. Route refs to last focused editor. Scope previews/uploads per session. Cancel releases only edit staging and restores focus. Share input/IME, 44px touch targets and 120ms fade. Skip motion during manipulation or reduced motion.

Enter reading before replacing trigger. Focus synchronously. Stay mounted through previews/history. Preserve extent during zero-height autosize. Correct scroll before paint within 1 CSS px. Release follow without height animation. Only Send freezes, validates generation/source/fingerprint, stops exact running source gracefully, revalidates and replaces. Enter cannot answer old input. Keep slash literal. Block IME send and recall overwrite. Inspect versions read-only. Use restores unsent. Reveal exact draft via bounded history.

On Send the [viewport](flower-streaming-stability.md#shared-conversation-presentation) holds the row until acceptance and publication as latest user message, in either order. Anchor exact replacement. Use Latest for tool/text-first replies. Join initial process read before fetching missing tail page. Cap animation steps at 24 ms. Honor reduced motion.

Resolve wheel travel before moving. Reading, selection or thread/viewport changes cancel pending return permanently. Recheck ownership after reads/retries in main, private and embedded editors. Respect read-only hosts.

## Canonical admission and transport

Floret `runtime.ThreadMessageEditor` (v7.111.3+) takes thread/source/expected complete input/immutable key. Check eligibility and stop, then atomically append revision boundary, turn marker and replacement. Preserve originals. New TurnID/RunID and lineage exclude superseded output without text matching. Steering, Goal input, unknown effects, host work and children can block. No rollback, replay, child cancellation or fallback. Reads/restart/Fork retain Goal/Todo/queue/usage and deleted-Goal suppression. Fence post-Stop admission during shutdown. Floret owns 37→38/logical 12→13. Forks lack ancestor revision access. Provider-context v12 retains compatible prefix/fixtures, resets changed interruption context and isolates new fork fragments.

`GET /_redeven_proxy/api/ai/threads/:id/message-edit` returns draft/fingerprint/generation. `revision_request_key` selects history. Strict POST binds source/generation/stop/restored key and edits. Env HTTP/Desktop IPC recheck interactive RWX. Allowlist exact Desktop method/query. Retain original/restored resource IDs only. Stage new via headers/IPC without body credentials. Preserve text, excluding runtime facts/locators/secrets/context. Lookup before replay preparation. ACK exact repeats. Changed payload/source/generation conflicts. Admit independently of refresh.

## Reads and failures

Offer Edit on latest eligible root/private input and Previous version on replacements. Omit for read-only, unsent or unsupported rows. During catch-up keep position by time, contrast and focus. Disable reads/open even on hover. `FlowerSurface.replyLoading.browser.test.tsx` covers fast and slow refresh.

Focus, pointer and activation share one canonical read per transcript. No mount, scroll or selection prefetch. Open prepared item synchronously. IDs confer no rights. Cancel/invalidate on host, selection, eligibility or access change. Private edits/inspection require creator-bound parent/child route.

Retain rejected draft/error. Freeze payload/key on lost receipt or 5xx. Retry exact command once per explicit activation. No rekey, cancel or removal while uncertain. Keep vanished source display-only until ACK or explicit post-rejection cancel. No history, model or read authority. Never resubmit on restart.

# Boundaries

Fork separately. No older edits, undo, branch-tree composer, tool replay or Goal/queue changes. Git retains Codex/OpenCode/DeepSeek cancellation and atomic revision comparisons.

# Evidence

`internal/ai/message_edit{,_test}.go`, `server_ai_message_edit_test.go`, `FlowerMessageEditor.tsx` and `FlowerSurface.messageEdit.browser.test.tsx` cover admission, retries, resources, input isolation, readiness, bounded reads and anchors. Adapter/IPC tests verify host allowlists. See [submission](flower-turn-launcher.md) and [long-thread qualification](../operations/flower-long-thread-gate.md).
