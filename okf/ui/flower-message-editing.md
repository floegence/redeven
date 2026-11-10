---
type: UI Contract
title: Flower latest user message editing
tags: [flower, composer, revisions, history]
lifecycle: contract
reviewed_at: "2026-11-10"
---
# Summary

Edit the latest eligible user message in its original transcript row. Opening the editor is read-only. Sending creates an immutable replacement branch inside the same thread, preserving the original version. Floret owns conversation admission and history; Redeven owns authorization, resource preparation and presentation.

# Contract

## Interaction

The latest canonically eligible user row exposes a pencil action. Its displayed body and actions become one inline editor containing the complete text, captured references and admitted attachments. The bottom composer remains mounted and usable throughout editing, with the same input node, ordinary draft, selection, resources and responsive toolbar. The source-row editor owns a separate draft session, textarea, autosizing, composition, reference suggestions and attachment controller. Both use the existing draft coordinator and resource primitives; neither switches the other input's session or dispatches its commands. Cancelling or confirming a revision never overwrites the ordinary draft. Ordinary Send and slash commands retain their existing behavior even while an edit is open or unresolved; source authority still decides whether a later revision can be admitted. Do not insert headings, instructions, model settings or context-usage controls into the inline editor. Cancel is an accessible X beside Send; Escape cancels and returns focus to the source row's pencil.

The row keeps its canonical identity. Opening stops viewport following, preserves the reading anchor and focuses the inline input without scrolling to the bottom; it does not stop the run. History paging protects a mounted editor even while a preview owns focus. The editor fits the transcript column on desktop and mobile, with touch-sized actions. Attachment removal stays visible while editing. Retained attachments use the admitted-attachment preview loader independently of staged-upload support. Removing a retained attachment only changes the local draft; cancelling releases only the edit staging scope, preserving ordinary-draft uploads. File/directory suggestions and captured-context previews use the same controls and exact reference identities as ordinary composition. Sidebar thread-reference actions target the last focused input; opening an inline editor does not redirect references after the user returns to the ordinary input.

Opening and cancelling preserve the screen position of content above the source row, while the ordinary composer keeps its height and the transcript keeps its viewport extent, including when that ordinary draft is tall. The existing scroll controller admits the action as reading intent before replacing its trigger; native pointer release cannot restore tail following. It corrects viewport-range changes before the next frame and retains only the trailing room needed for that reading position. Autosizing holds the input entry's current extent while measuring a zero-height textarea, then releases it for the final measured size; the measurement probe must not clamp the transcript. No height animation, delayed focus or second scroll owner is introduced. Desktop, narrow-screen, native touch and keyboard regressions measure every frame through repeated opening/cancellation, including complete long text and resources, with a maximum 1 CSS px drift.

Editing remains local until Send. For a running turn, Send means stop the exact source turn gracefully, recheck authority and submit the replacement. Opening, typing, inspecting previous versions and canceling never stop execution. Waiting-input interactions use the same edit submission path; Enter does not answer the old question. IME composition never submits. Slash-prefixed replacement text remains literal. Reference suggestions retain their ordinary keyboard behavior; prompt-history recall does not replace an edit draft.

A clock action opens the previous version read-only. Use this version restores its input into the editor and still requires Send. Switching threads retains each independent draft; returning reads around the exact source item and reveals the inline editor, even when the latest reply is far below or outside the bounded historical window. Late responses update only their originating edit. Asynchronous uploads, previews, long-paste conversion and selection restoration retain their originating input; completion cannot steal focus from the other input. Reference previews identify both their draft session and local reference, so equal local IDs in different inputs cannot alias. A confirmed resend reveals the latest output only if navigation and reading intent have not changed while admission was pending. Read-only surfaces expose no edit capability.

Eligibility observes only message membership, thread status and the latest user identity. Reading immutable roles must not subscribe to every retained assistant row; a 2,400-row regression bounds the dependency count while preserving new-user and identity changes.

Copy, edit and previous-version actions share icon size, tone, hit area, hover and keyboard-focus treatment; mobile actions have at least 44px targets. The visible edit action already owns the complete canonical draft from eligibility preparation. Clicking opens that exact input synchronously, including resources, without another network read or a truncated preview. Focus and input are available before the next paint. Only Send revalidates the frozen storage generation, source identity and fingerprint; stale rejection retains the local correction. The editor uses a 120ms opacity-only entry transition without animating layout or delaying input. Reduced-motion and direct-manipulation preferences settle it immediately and never replay entry on release.

## Canonical ownership and admission

Consume the published Floret dependency in `go.mod` through optional `runtime.ThreadMessageEditor` (introduced in v7.111.3). The request identifies the thread, source item, exact complete expected input and an immutable request key. Floret validates eligibility, cancels if explicitly requested, and atomically appends the revision boundary, new turn marker and replacement user entry. Original journal bytes remain intact. Execution uses the normal provider pipeline with fresh TurnID/RunID and an explicit prompt-lineage boundary; superseded responses never leak into the new model context.

The latest source is not guessed from a visible text match. Applied steering, Goal submission, unknown effects, outstanding bound host work and open children from the discarded turn can make the source ineligible. No automatic tool replay, child cancellation, file rollback or fallback to an older input is permitted. Goal, Todo, queue and accumulated usage survive; deleted-Goal suppression names the replacement input consistently in full and bounded reads, after restart and Fork. Host shutdown fences replacement admission after the asynchronous Stop transition.

Floret domain migration 37 to 38 and logical storage fence 12 to 13 preserve the released migration lineage. Hosts treat these records as opaque; there is no Redeven transcript or lifecycle mirror. Fork provenance never authorizes reading another thread's revision history.

## Product transport and resources

`GET /_redeven_proxy/api/ai/threads/:id/message-edit` returns the canonical draft, full-input fingerprint and storage generation. The optional single `revision_request_key` selects an immutable historical version. `POST` submits a strict JSON command with source identity, frozen generation, stop intent, optional restoration key and complete edited content.

Both Env HTTP and Desktop IPC require fresh product authorization. Desktop allows only exact GET/POST methods and exact bounded history query parameters. RWX and interactive endpoint authority are required. Captured reference text remains intact; retained resource IDs must belong to the selected original or restored input. New uploads use the existing scoped staging capability in headers/IPC metadata, never in the JSON body. Runtime facts, opaque resource locators, credentials and supplemental context never enter draft/history DTOs.

The immutable command includes every retained and added resource. Canonical lookup precedes resource preparation on replay. Same-key identical payload returns the original acknowledgement; changed payload, stale source or changed storage generation fails. Confirmed admission does not depend on a subsequent UI refresh.

The v7.111 dependency also introduces the explicit provider-context v12 boundary for interruption history. Upgrade acceptance preserves canonical prose, immutable released fixtures and native fragments when their canonical prefix is unchanged. Changed interruption context resets incompatible state; newly produced native fragments survive restart and remain isolated from Fork.

## Failure handling

A rejected request keeps the editable draft and displays the actual error. A lost response or 5xx result freezes the exact payload and key; explicit Retry resends that command once per user action. No hidden retry, new key, cancellation or resource removal can discard an unresolved command. If live observation removes the original row before the response arrives, the local edit session retains its source-row placement until acknowledgement or explicit cancellation after rejection. This presentation-only row never enters ThreadCache, canonical reads or future model context; it does not authorize rereading a superseded source. Detached UI state does not authorize task replay. Edit drafts are browser presentation state, not a durable pending engine operation; process restart never automatically resubmits them.

History lookup is explicit and can read the complete retained source projection; ordinary live token updates do not reload eligibility or history. Published Floret v7.113.3 scans bounded body-free metadata backwards and materializes only the selected complete input, preserving exact fingerprints and canonical restrictions. Automatic eligibility runs only after authoritative history and layout are ready and a user row is mounted in the reading window. Two animation frames let navigation paint first. Offscreen inputs incur no draft read until their row enters the window. Selection intent (including pending navigation), eligibility changes and disposal cancel reads through AbortSignal and the Env HTTP/Desktop read owner. Editor opening stays synchronous from the prepared complete draft; explicit version lookup uses the cancelable read deadline; uncertain edit commands keep their separate immutable retry rules. Eligibility refreshes only when selected thread, latest user identity, status, access or confirmed edit changes. Latest-user lookup observes message membership and selected user identity without subscribing to every retained row; the 2,400-row regression preserves identity updates, replacement and removal. The version dialog presents the prior source turn rather than inserting its output into the live thread.

# Decisions and comparative evidence

The comparison uses pinned source snapshots, not a claim about the latest binaries:

- Codex `ba0d0e1f74ee0f41c27ef24b37ed5fc030b487e7`, `codex-rs/tui/src/app_backtrack.rs`: backtrack previews select a user prompt, request revert-before-turn, and restore the prompt into the composer. Flower reuses its input and resource controls in the original message row and postpones canonical mutation until Send, keeping cancellation local.
- OpenCode v2.0.32 `843a6c514e606b436a7fe713422ace0a93ad3d61`, `packages/core/src/session.ts`: separates revert stage, clear and commit. Flower uses one atomic revision admission instead of adding an independently durable staged-revert lifecycle.
- DeepSeek Harness `ce7073d51254c26cd63b22a60835b8f948deb447`, `packages/client/ui-chat/src/client/apply.ts`: branches at an explicit sequence and opens the child session. Flower retains immutable historical provenance but keeps latest-message editing in the existing thread; explicit Fork remains a separate user action.

# Boundaries

Floret alone owns immutable revision admission and conversation history. Redeven owns authorized transport, resources and local edit presentation; it never rewrites canonical records or replays uncertain effects.

Non-goals: editing arbitrary older messages, undoing real tool side effects, branch trees in the composer, automatically replaying failed tools, or changing Goal/queue semantics. These would require independent product decisions.

Opening, inspecting or cancelling an edit is read-only. Only explicit Send stops the exact source execution and submits an immutable replacement. Floret owns conversation history; Redeven never rewrites canonical records or silently resubmits stale edits.

# Evidence

- [Product service and source validation](../../internal/ai/message_edit.go), [service regressions](../../internal/ai/message_edit_test.go).
- [Real HTTP acceptance](../../internal/codeapp/appserver/server_ai_message_edit_test.go): opening during execution, strict payloads, graceful replacement, same-key replay, stale/conflicting input, version reads and permissions.
- [Inline editor ownership](../../internal/flower_ui/src/composer/FlowerMessageEditor.tsx).
- [Browser interaction](../../internal/envapp/ui_src/src/ui/FlowerSurface.messageEdit.browser.test.tsx): immediate complete input with a hanging duplicate read, first-frame sizing/focus, uniform actions/touch targets, reduced motion, stale-source rejection, source-row ownership, independent ordinary drafts/resources, active/waiting turns, exact retry, simultaneous ordinary submission, persistent bottom DOM/selection/geometry, independently staged uploads and preview scopes, long-paste conversion/restore, resource preview/removal, mobile IME, reading anchors, bounded restoration and delayed responses.
- [Shared adapter](../../internal/flower_ui/src/runtimeFlowerSurfaceAdapter.test.ts), [Desktop allowlist](../../desktop/src/main/runtimeFlowerRoutes.test.ts), [Desktop transport](../../desktop/src/welcome/flower/localEnvironmentFlowerSurfaceAdapter.client.test.tsx), [Env transport](../../internal/envapp/ui_src/src/ui/flower/envLocalFlowerSurfaceAdapter.test.ts).
- [Submission and recall](flower-turn-launcher.md), [long-thread acceptance](../operations/flower-long-thread-gate.md).
