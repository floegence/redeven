---
type: UI Contract
title: App creation interaction
tags: [ui, plugins, authoring, drafts, preview]
lifecycle: contract
reviewed_at: "2026-11-23"
---
# Summary

`app_draft` selects an exact workspace draft across restart. Reject `plugin_draft`. Only committed install supplies `installed_app_instance_id`. Authoring persists drafts independently of preview readiness. Identify displayed artifact by build and package version even with newer edits or unapplied builds.

# Contract

## Creation and durable drafts

Authenticated `/_redeven_proxy/api/app-creation` manages drafts. Reopen/update by local instance ID. Package `app_id` identifies the published App across installations.

Load authenticated creation/history lazily. Hide dedicated threads from ordinary lists. Back follows shell guard through detail, history and Center. Cancel retains page/mobile sidebar. Settings, Applications and Environment launcher overlay in place. [Settings retention](runtime-settings.md)

Ordinary Flower `/plugin` attaches removable source-thread badge. Title navigates via guard. Removing stays in Studio. Consume only on accepted first submission to new draft. Remember accepted/current destination per Environment/renderer source independently of Desktop port. Prefer explicit URL/restart draft. Never substitute missing drafts, restore Studio standalone or store content/rights in navigation.

Keep the empty composer interactive during a single ≤240ms entrance. No remount/focus change, retrigger on typing/save or motion when reduced. After Send retain iframe across mobile tabs/desktop size changes. Conversation defaults to 280–328px, adjustable 280–720px with 360px canvas reserved; temporary clamp does not overwrite preference. One toolbar switches to comment mode. One ordinary Send; embedded HTML remains source. Titles prefer user, verified preview, then localized untitled. Checks show actual stages/logs.

Order history by modification. Join body-free owner summaries with builds. Pending approval/input outranks running. Separate build version, status and historical selection. Preserve query, rows and focus over visible/focused five-second refresh. Distinguish failure from idle. Verify icon digest/authenticated URL. Never write titles from lists.

Idempotent create has durable URL; authority-free IndexedDB stores unsent text, File bytes and transaction status. Await create/capture/save on exit; keep page on failure/missing bytes and protect unsaved unload. Bounded exact-session restart transfers drafts/files/comments/route across private origins before ACK/mount; reauthorize reads, never transfer grants, ports, targets or credentials. Rename/delete guard revision and pending create. Resume interrupted cleanup/admission.

## Preview and installation

Read canonical SDK action state before mount. Development home/workspace/Environment resources are distinct and draft-private. Process declaration does not block viewing; development Host starts no process/listener. Connections still require reviewed destinations; selections/confirmations bind exact resource. More → Capabilities is read-only: distinguish undeclared method, missing adapter, policy and past rejection. Empty blockers prove admission only. Clear stale failure results; fence by visible workspace/artifact.

Refresh preserves running iframe. Once per ready visible artifact/generation, retire a rejected gateway lease, refresh inventory and reopen the same target without replaying the call. Repeated errors and installed surfaces need explicit retry. Follow latest applies verified builds only after unsaved-close review; failure retains last good frame. Defer while hidden, commenting, reviewing install or reconciling unknown effects. Cancel pins current; failed apply pauses target. Persist before serialized apply. Reconcile lost reply without fallback; re-read authority after close/failed update. Fresh container per artifact/generation.

Install/Update binds displayed bytes and selected grants to the formal instance; pause auto-apply. Preview access never transfers. Installed Open checks current inventory; missing access offers exact trusted review, distinct from denied/disabled/unavailable. Grants start no turn. Conflicts may open explicit Flower repair via outbox, preserving composer. Changed release bytes require higher SemVer. Reconcile original install on reload: unknown blocks replacement, committed survives inventory failure, confirmed absence needs fresh review.

## Visual comments

Studio keeps iframe and geometry stable. [Plugin visual comments](plugin-visual-comments.md) owns capture, grouping, editing, motion, cancellation and submission.

## Decoration

Keep decorative empty-state artwork fixed, inert, hidden from assistive tech and clear of sandbox content. Pause on hide, inactivity or failure. Use static dots for reduced motion/forced colors. Clear hover on exit.

# Boundaries

Delete awaits preview close, revocation and platform removal. Canceled close preserves drafts. Rejected delete opens fresh preview only while active. Retire SDK before routes. [App Center interaction](plugin-center-interaction.md) and [plugin surfaces](plugin-surfaces.md) govern navigation, global overlays, authority and owner windows.

# Evidence

`AppPreviewAccess.browser.test.tsx` verifies direct opening, blocked states and frame retention. `TestAuthorFlowerBrowser` covers real Host/SDK first use without grants, model/native approval, reload, narrow layout and separate exact installation/installed turn with a deterministic provider. No arbitrary-package claim.

`AppCreationAnimation.browser.test.tsx` covers decorative geometry/motion. Workspace/library tests cover drafts, review and status; `TestPluginDraftHistoryShowsCanonicalWorkWhileKeepingLatestBuildVersion` checks canonical status over HTTP. Shell tests qualify guarded navigation; [creation-model qualification](../ai/flower-plugin-generation.md) separately checks model execution.
