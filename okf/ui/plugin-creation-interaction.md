---
type: UI Contract
title: App creation interaction
tags: [ui, plugins, authoring, drafts, preview]
lifecycle: contract
reviewed_at: "2026-11-23"
---
# Summary

`app_draft` selects the exact draft in a workspace URL and across desktop restart; `plugin_draft` is not a supported selector. A draft is not an installation. Only a committed install supplies `installed_app_instance_id`.

App creation preserves durable drafts, exact preview identity and explicit installation review. The shell owns workspace and ancestor navigation through the shared departure guard. Authoring owns project state, persistence, preview selection and visual comment entry.

Draft save status is independent of preview readiness. The preview selector identifies the displayed artifact by build and package version, not the latest source edits or a newer unapplied build.

# Contract

## Creation and durable drafts

The authenticated `/_redeven_proxy/api/app-creation` routes manage App drafts. After installation, a draft's `installed_app_instance_id` identifies the exact local instance used for reopening and updates. The package's `app_id` identifies the published App across installations.

Creation/history are lazy authenticated destinations with dedicated threads hidden from ordinary lists. Back traverses detail, history, Center through the shared departure guard. Cancel preserves page/mobile sidebar. Settings, Applications and Environment launcher are overlays, not departures; see [Settings retention](runtime-settings.md).

`/plugin` from ordinary Flower shows a removable badge for the exact source thread. Its title navigates via the guard; remove stays in Studio. Consume the reference only on accepted first submission of a new draft. Existing drafts never acquire it. Record accepted destination and whether current per Environment/renderer source, independent of Desktop port. Explicit URL/restart draft wins on restore. Never substitute a missing draft or restore Studio into standalone windows. Navigation stores no content or rights.

Keep the empty composer interactive during a single ≤240ms entrance. No remount/focus change, retrigger on typing/save or motion when reduced. After Send retain iframe across mobile tabs/desktop size changes. Conversation defaults to 280–328px, adjustable 280–720px with 360px canvas reserved; temporary clamp does not overwrite preference. One toolbar switches to comment mode. One ordinary Send; embedded HTML remains source. Titles prefer user, verified preview, then localized untitled. Checks show actual stages/logs.

History sorts by modification. Combine owner-scoped summaries (no bodies) with build activity. Pending approval/input outranks running; keep build version separate from active status and selected historical version. Failed read is not idle. Visible/focused five-second refresh retains query/rows/focus. Verify icon digest/authenticated URL. Listing never writes titles.

Idempotent create has durable URL; authority-free IndexedDB stores unsent text, File bytes and transaction status. Await create/capture/save on exit; keep page on failure/missing bytes and protect unsaved unload. Bounded exact-session restart transfers drafts/files/comments/route across private origins before ACK/mount; reauthorize reads, never transfer grants, ports, targets or credentials. Rename/delete guard revision and pending create. Resume interrupted cleanup/admission.

## Preview and installation

Read canonical SDK action state before mount. Development home/workspace/Environment resources are distinct and draft-private. Process declaration does not block viewing; development Host starts no process/listener. Connections still require reviewed destinations; selections/confirmations bind exact resource. More → Capabilities is read-only: distinguish undeclared method, missing adapter, policy and past rejection. Empty blockers prove admission only. Clear stale failure results; fence by visible workspace/artifact.

Refresh preserves running iframe. Once per ready visible artifact/generation, retire a rejected gateway lease, refresh inventory and reopen the same target without replaying the call. Repeated errors and installed surfaces need explicit retry. Follow latest applies verified builds only after unsaved-close review; failure retains last good frame. Defer while hidden, commenting, reviewing install or reconciling unknown effects. Cancel pins current; failed apply pauses target. Persist before serialized apply. Reconcile lost reply without fallback; re-read authority after close/failed update. Fresh container per artifact/generation.

Install/Update binds displayed bytes and selected grants to the formal instance; pause auto-apply. Preview access never transfers. Installed Open checks current inventory; missing access offers exact trusted review, distinct from denied/disabled/unavailable. Grants start no turn. Conflicts may open explicit Flower repair via outbox, preserving composer. Changed release bytes require higher SemVer. Reconcile original install on reload: unknown blocks replacement, committed survives inventory failure, confirmed absence needs fresh review.

## Visual comments

[Plugin visual comments](plugin-visual-comments.md) owns capture, grouped regions,
editing, motion, cancellation and model-bound submission. Preview geometry and
the running iframe remain stable throughout review.

## Decoration

Empty-state artwork is decorative, stationary, inaccessible to input/assistive tech and never progress. Pause on hide, inactivity or failure; use static dots for reduced motion/forced colors. Clear hover on departure; never obscure sandbox content.

# Boundaries

Delete awaits preview close/revocation/platform removal; canceled close preserves drafts, rejected delete reopens fresh preview only while active. Retire SDK before routes. Management grants no execution. Global placement covers Settings/confirmations, not ordinary widget menus. Shared navigation and owner windows follow [App Center interaction](plugin-center-interaction.md) and [plugin surfaces](plugin-surfaces.md).

# Evidence

`AppPreviewAccess.browser.test.tsx` verifies direct opening, blocked states and frame retention. `TestAuthorFlowerBrowser` covers real Host/SDK first use without grants, model/native approval, reload, narrow layout and separate exact installation/installed turn with a deterministic provider. No arbitrary-package claim.

`AppCreationAnimation.browser.test.tsx` covers decorative geometry/motion. Workspace/library tests cover drafts, review and status; `TestPluginDraftHistoryShowsCanonicalWorkWhileKeepingLatestBuildVersion` checks canonical status over HTTP. Shell tests qualify guarded navigation; [creation-model qualification](../ai/flower-plugin-generation.md) separately checks model execution.
