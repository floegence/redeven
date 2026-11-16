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

The eligible row's pencil replaces its body/actions with the complete text, references and admitted attachments. The bottom composer stays mounted and usable with its original node, draft, selection, resources and toolbar. The inline editor has its own draft session, textarea, autosizing, IME, suggestions and attachment controller, using existing primitives. Neither input dispatches the other's commands or replaces its draft; ordinary Send/slash commands remain available while an edit is open or unresolved. Sidebar references follow the last focused input. Reference previews bind both session and local reference ID.

The row retains canonical identity. Opening admits reading intent before replacing the trigger, stops following, preserves the anchor and focuses synchronously without stopping execution or scrolling to the tail. Native pointer release cannot restore following. History paging protects the mounted editor even when a preview has focus. Opening/canceling preserves content above it, ordinary-composer height and viewport extent, including tall drafts. The existing scroll owner corrects range changes before paint and retains only necessary trailing room. Autosizing holds entry extent during its zero-height probe, then releases it for the measured size; it never clamps the transcript. No height animation, delayed focus or second scroll owner. Frame-by-frame desktop/narrow/touch/keyboard checks permit at most 1 CSS px drift.

Use ordinary resource controls and exact reference identities. Retained attachment preview is independent of staged-upload capability; removal is local and Cancel releases only edit staging. Async uploads, previews, long-paste conversion and selection restoration remain with their originating input and cannot steal focus. Keep removal visible and actions touch-sized. Copy/edit/version controls share icon/tone/hit/focus treatment; mobile targets are at least 44px. The editor has no extra headings, model settings or usage controls. Cancel is an accessible X beside Send; Escape restores pencil focus. Entry is 120ms opacity-only, immediate under reduced-motion/direct manipulation, never replayed on release.

Only Send rechecks frozen generation/source/fingerprint. During execution it gracefully stops the exact source turn, revalidates and submits replacement. Opening/typing/history/Cancel never stop. Waiting-input edits use this path; Enter cannot answer the old question, IME cannot submit, slash text is literal, suggestions retain ordinary keys and prompt recall cannot overwrite edits. The clock opens a previous version read-only; Use this version restores input but still requires Send. Per-thread drafts survive selection changes; return reads around and reveals the exact source even outside the historical window. Late replies affect only their edit. A confirmed resend reveals Latest only if navigation/reading intent is unchanged. Read-only surfaces expose no edit.

## Canonical admission and transport

Use published `runtime.ThreadMessageEditor` from `go.mod` (introduced Floret v7.111.3). Identify thread, source item, complete expected input and immutable request key. Floret validates eligibility/explicit stop and atomically appends revision boundary, new turn marker and replacement user entry. Original journal bytes remain; normal provider execution uses fresh TurnID/RunID and prompt lineage, excluding superseded output.

Never guess source by visible text. Steering, Goal input, unknown effects, bound host work or open children can make it ineligible. No tool replay, child cancellation, rollback or older-input fallback. Goal/Todo/queue/usage survive; deleted-Goal suppression identifies the replacement consistently in full/bounded reads, restart and Fork. Shutdown fences admission after asynchronous Stop. Floret owns domain 37→38/logical 12→13 migration; hosts keep stores opaque and Fork provenance grants no cross-thread revision reads. Provider-context v12 preserves canonical prose/released fixtures and unchanged-prefix native fragments; changed interruption context resets incompatible state, while new fragments survive restart and remain Fork-isolated.

`GET /_redeven_proxy/api/ai/threads/:id/message-edit` returns complete draft/fingerprint/generation; one optional `revision_request_key` selects history. Strict POST carries source, frozen generation, stop intent, optional restoration key and all edited content/resources. Env HTTP/Desktop IPC require fresh RWX and interactive authority. Desktop admits only exact GET/POST and bounded history query parameters. Retained IDs belong to the original/restored input; new uploads use existing scoped header/IPC staging, never body credentials. Preserve captured text; exclude runtime facts, opaque locators, credentials and supplemental context from DTOs. Canonical lookup precedes replay resource preparation. Identical same-key commands return original ACK; changed payload/source/generation fails. Admission does not depend on later refresh.

## Reads and failures

Prepared complete canonical drafts open synchronously without a duplicate read or truncated preview. Eligibility observes membership/status/latest user identity, not each assistant row. Floret v7.113.3 reads bounded body-free metadata backwards and materializes only selected complete input. Automatic reads wait for authoritative history/layout and mounted user row, then two animation frames. Offscreen rows incur no read. Selection intent, eligibility change and disposal abort through Env/Desktop owners; explicit version reads use cancelable deadlines. Only thread/latest-user/status/access/confirmed-edit changes refresh eligibility, never token updates. The 2,400-row regression bounds dependencies and preserves replacement/removal identity. Version output stays in its dialog.

Rejection preserves editable draft/error. Lost response or 5xx freezes payload/key; each explicit Retry resends that exact command once. No hidden retry, new key, cancellation or resource removal may discard uncertainty. If observation removes the source, keep presentation-only placement until ACK or explicit cancellation after rejection; it never enters ThreadCache, canonical history or model context, or authorizes superseded rereads. Browser drafts are not durable engine operations; restart never resubmits them.

# Boundaries

No arbitrary older-message editing, tool-side-effect undo, composer branch tree, automatic tool replay or Goal/queue redesign. Floret alone owns immutable revisions; explicit Fork remains separate. Earlier Codex/OpenCode/DeepSeek comparisons motivated local cancellation and atomic same-thread revision; Git retains those pinned comparison notes.

# Evidence

`internal/ai/message_edit{,_test}.go`, `server_ai_message_edit_test.go`, `FlowerMessageEditor.tsx` and `FlowerSurface.messageEdit.browser.test.tsx` cover canonical/HTTP admission, exact retries/resources, independent inputs, first-frame readiness, bounded reads and frame-by-frame anchors. Adapter/IPC allowlist tests cover both hosts. See [submission](flower-turn-launcher.md) and [long-thread qualification](../operations/flower-long-thread-gate.md).
