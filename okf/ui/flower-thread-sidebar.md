---
type: UI Contract
title: Flower conversation sidebar
tags: [flower, sidebar, navigation, pins, interaction]
lifecycle: contract
reviewed_at: "2026-11-28"
---
# Summary

Shared Desktop/Env rows are ThreadID-owned, pins endpoint-owned and details canonical ThreadCache-owned. Copy selection uses captured text after focus changes; explicit Copy message normalizes only that message. Weak row identity avoids transcript/backend scans.

# Contract

Root pages seek the pin rank, last interaction and thread ID within each authorized endpoint and namespace. A continuation binds the reader, workspace and plugin scope to the connection epoch and ordering revision. The settings connection records the previous position of up to 4,096 root changes. A restart, external writer or expired revision requires a fresh page. Membership is authorized again before summaries are sent. Each observer retains at most one page of root IDs during workspace initialization.

## Resizing

Desktop prefers 272 CSS px (220–512), reserving 480px for content; below 700px use drawer capped at 380px. Temporary clamping never overwrites preference. Mobile/embedded/companion independent. Coalesce pointer resize to one frame and save on settle; keyboard saves immediately. Storage failure cannot disrupt input or reparse history. Only overflowing hovered/focused titles reveal full text; never rewrite canonical or manual names.

## Conversation header

Desktop header 32px, title 12px, actions 28px (44px touch). Title edits existing ThreadID during loading/execution using sidebar's save/cache owner. Keep pencil focus/touch accessible. Files, [subagents](flower-subagent-detail.md) (even empty) and computer assistance open directly; More only available connection/settings actions. Companion/embedded own layouts.

## Selection and detail reads
[Selection](flower-thread-selection.md) owns commitment/bounded reads/cancellation; sidebar reserves feedback, ThreadCache owns committed detail.

## Reference action
Right-click/More/Shift+F10 share a ThreadID menu; [references](flower-composer-references.md#reference-previews-and-thread-references) owns dedupe/preview/admission.

## Context menu response
First-frame complete menus use compact published tokens/44px touch targets. One ResizeObserver provides client border box; SurfaceFloatingLayer clamps without replacing focus. Truncated paths keep hover text. Destructive text uses error ink/10% tint; disabled stays disabled. Links/editors/previews/terminals retain their menus.

## Pending replies and approvals
Localized labels sit beside title within bounded progress width; updates require no selection.

## Pin ordering

Single-line search has independent query clear and removable exclusive attention/running/unread filter. Return focus to input, preserve other filter; shorten narrow label, not accessible name. Search disables pin reorder. One global ranked pin region across directories in both views. Keep work/unread slot and row/focus, expose pin on hover/focus/touch. Size actual/skeleton rows via `.flower-thread-rows`, not moving cards. Expand needed batches; failure reverts only its presentation and reconciles via stream or one command read.

## Directory view

Confirmed sends, queued input, explicit retry/resume and decisions advance one navigation timestamp; repeated receipt keeps original, existing rows default to creation. Group by local midnight. Keep relative order of surviving first six unpinned in today/each directory; new members enter first. Remember only front-row IDs in host preference scope; search filters same order.

Filters span authorized directories/pins; show matching workspace without changing read acknowledgement. Freeze scoped root IDs for five minutes and recheck access on each page. Live baseline and fresh page share interaction order. Action/running filters read bounded canonical pages per active run, ≤3 concurrent; elapsed uses matching turn start, verified pending decisions oldest first. Missing time never hides status. Close cancels reads.

At local width ≤18rem (22.5 coarse), mode selector uses accessible icons; elsewhere labels. Directory uses full path, six initial/six more, reset on collapse. Pin-only directory permits New without changing default. Single summary pass includes unloaded collapsed work, no per-header polls/history. Floe disclosure takes 280ms; departing rows immediately inert/hidden. Retain identity on reversal; respect reduced motion and user scroll.

Right-click or Shift+F10 on a directory header offers New chat, Open folder, Open terminal and Copy path for that group, without selecting a thread or toggling disclosure. The unassigned group starts an explicitly unbound draft; its path actions stay disabled. [Directory navigation](flower-working-directory-navigation.md) owns capabilities and destinations.

Migrate renderer preference only when host value absent. Drag title or use Alt+Up/Down/touch long press to reorder; swipe scrolls, search disables reorder. Frame-coalesce hit/edge-scroll, save once on release; cancel/Escape/blur/outside/teardown release ownership. Workspace picker searches pins; directory owns unpinned paging/New. Selection clears blocking filter, opens only required group/batch before scroll. Unpin expands destination first; mobile waits for reopened drawer. Background updates never scroll.

## Stable presentation and convergence
Key rows by ThreadID/labels separately. Publish each summary batch once under revision/title rules; retain focus/menus/waves.

Only overflowing conversation titles fade at the right edge, without an ellipsis. Titles that fit, timestamps, status and actions stay clear. Selection changes colors, not title weight or visible prefix; keyboard focus stays visible and the accessible name retains the full title.

# Boundaries

[Storage](../ai/flower-storage-ownership-and-migrations.md) owns upgrades; [read state](flower-read-state.md) owns acknowledgement. Detail success proves no seen content.

# Evidence

FlowerThreadList.directory.browser.test.tsx covers native pointer/touch/cancel/disclosure/focus/pins/locales/persistence, both painted label layers, breakpoint resize and interrupted selection; FlowerSurface.mobile covers deferred reveal. check_flower_sidebar_responsiveness.mjs verifies production Electron compact native/painted labels, motion/minification/reduced motion/resize/one save/content/no extra fetch. check_flower_directory_persistence.mjs verifies restart and ephemeral partitions. Context-action browser/Electron checks cover immediate menus/edit/exact copy; runners clean owned resources.
