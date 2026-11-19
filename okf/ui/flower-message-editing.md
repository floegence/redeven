---
type: UI Contract
title: Flower latest user message editing
tags: [flower, composer, revisions, history]
lifecycle: contract
reviewed_at: "2026-11-10"
---
# Summary

The latest eligible user message is edited in its original row. Opening is read-only; Send creates an immutable replacement in the same thread. Floret owns history/admission, while Redeven owns authorized transport, resources and independent local drafts. Original versions remain inspectable, and unresolved submissions retain their exact command identity.

# Contract

## Interaction and reading position

Pencil replaces the eligible row with complete text/references/attachments. Bottom composer remains mounted and usable with its original input, selection and resources. Separate edit session uses shared autosize/IME/suggestion/resource primitives; last focused input owns sidebar references and preview keys include session. Uploads, long paste, previews and late replies never steal focus or cross inputs. Retained previews do not require staging permission; Cancel releases edit staging only. Use shared actions, visible removal/44 px mobile targets, accessible X by Send and Escape focus return. No extra headings/settings. Entry is opacity-only 120 ms, immediate for reduced motion/direct manipulation.

Opening keeps canonical row and admits reading before replacing trigger. Focus synchronously; pointer release cannot restore follow. Keep editor mounted during history/previews and preserve content, composer height and extent for tall drafts. The scroll owner corrects before paint; autosize holds extent through the zero-height probe. No height animation or second scroll owner; desktop/narrow/touch/keyboard drift at most 1 CSS px.

Only Send validates frozen generation/source/fingerprint, gracefully stops the exact source when running, revalidates and replaces. Open/typing/history/Cancel never stop. Enter cannot answer old input; IME does not submit, slash is literal, recall cannot overwrite edit. Clock opens a read-only version; Use this version restores input, not send. Retain drafts per thread; reveal exact row through bounded history on return. Confirmed send follows Latest only if reading/navigation unchanged. Read-only surfaces omit edit.

## Canonical admission and transport

Published `runtime.ThreadMessageEditor` (Floret v7.111.3+) takes exact thread/source/expected complete input and immutable request key. Floret checks eligibility/stop and atomically appends revision boundary, turn marker and replacement; original bytes remain. Fresh TurnID/RunID and lineage exclude superseded output. Never match by text. Steering, Goal input, unknown effects, host work and children may block. No rollback/replay/child cancel/older fallback. Preserve Goal/Todo/queue/usage and deleted-Goal suppression in reads/restart/Fork. Fence admission after asynchronous Stop during shutdown. Floret owns domain 37→38/logical 12→13. Fork grants no revision access to ancestor; provider-context v12 retains compatible prefix and fixtures, resetting changed interruption context without sharing new fragments across forks.

`GET /_redeven_proxy/api/ai/threads/:id/message-edit` returns complete draft/fingerprint/generation; optional `revision_request_key` selects history. Strict POST binds source/generation/stop/restored key and edited content. Env HTTP/Desktop IPC recheck interactive RWX; Desktop allowlists exact methods/query. Retained resource IDs belong to original/restored input; stage new ones via existing headers/IPC, no body credentials. Preserve exact text, exclude runtime facts/locators/credentials/context. Lookup before replay resource preparation; exact repeat ACKs, changed payload/source/generation conflicts. Refresh does not gate admission.

## Reads and failures

Prepared complete canonical drafts open synchronously without a duplicate read or truncated preview. Eligibility observes membership/status/latest user identity, not each assistant row. Floret v7.113.3 reads bounded body-free metadata backwards and materializes only selected complete input. Automatic reads wait for authoritative history/layout and mounted user row, then two animation frames. Offscreen rows incur no read. Selection intent, eligibility change and disposal abort through Env/Desktop owners; explicit version reads use cancelable deadlines. Only thread/latest-user/status/access/confirmed-edit changes refresh eligibility, never token updates. The 2,400-row regression bounds dependencies and preserves replacement/removal identity. Version output stays in its dialog.

Rejection preserves editable draft/error. Lost response or 5xx freezes payload/key; each explicit Retry resends that exact command once. No hidden retry, new key, cancellation or resource removal may discard uncertainty. If observation removes the source, keep presentation-only placement until ACK or explicit cancellation after rejection; it never enters ThreadCache, canonical history or model context, or authorizes superseded rereads. Browser drafts are not durable engine operations; restart never resubmits them.

# Boundaries

No arbitrary older-message editing, tool-side-effect undo, composer branch tree, automatic tool replay or Goal/queue redesign. Floret alone owns immutable revisions; explicit Fork remains separate. Earlier Codex/OpenCode/DeepSeek comparisons motivated local cancellation and atomic same-thread revision; Git retains those pinned comparison notes.

# Evidence

`internal/ai/message_edit{,_test}.go`, `server_ai_message_edit_test.go`, `FlowerMessageEditor.tsx` and `FlowerSurface.messageEdit.browser.test.tsx` cover canonical/HTTP admission, exact retries/resources, independent inputs, first-frame readiness, bounded reads and frame-by-frame anchors. Adapter/IPC allowlist tests cover both hosts. See [submission](flower-turn-launcher.md) and [long-thread qualification](../operations/flower-long-thread-gate.md).
