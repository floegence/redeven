---
type: UI Contract
title: Plugin creation interaction
tags: [ui, plugins, authoring, drafts, preview]
lifecycle: contract
reviewed_at: "2026-11-23"
---
# Summary

Plugin creation preserves durable drafts, exact preview identity and explicit installation review. The shell owns workspace and ancestor navigation through the shared departure guard; authoring owns project state, persistence, preview selection and visual comment entry.

Draft save status is independent of preview readiness. The preview selector identifies the displayed artifact by build and package version, not the latest source edits or a newer unapplied build.

# Contract

## Creation and durable drafts

Creation/history are addressable lazy pages awaiting authenticated readiness, with dedicated threads excluded from ordinary lists. Back traverses detail→history→Center; ordinary Flower remains retained/hidden. Actual navigation awaits close/persistence and cancel retains page/mobile sidebar. Settings, Applications and the independent environment launcher never invoke creation leave review; all Settings paths obey [overlay retention](runtime-settings.md).

From an ordinary Flower thread, `/plugin` shows its display title in an accented badge beside the Studio heading, without adding a row. Activating the title opens the exact source thread in the current mode after the normal Studio departure guard. The separate remove action stays in Studio and excludes the reference from the first turn; acceptance consumes it. Opening an existing plugin draft or creating without a source does not attach a reference.

One environment/renderer-source record stores remembered Center/history/new/exact-draft and whether current, surviving Desktop loopback-port changes. Accepted navigation updates it; leaving preserves destination; cancellation does not update. Startup restores current plugin page, with explicit draft URL/restart draft taking precedence. Standalone service/document windows do not restore it. Missing drafts keep exact identity/error/back. The record carries no content, execution or authority.

Empty-page entry uses Floe's 200ms ease-out, composer 40ms later, finishing within 240ms; one 4–6px opacity/settle affects no canvas/toolbar/layout. Input remains interactive: no remount/focus transfer/blur/scale/persistent transformed ancestor. Visible entry includes delayed readiness; typing/save/metadata cannot replay it. Hidden/started workspaces cancel; reduced motion is immediate.

After Send, conversation defaults 280–328px; published keyboard/drag separator allows 280–720px while reserving 360px canvas. Persist user preference through Desktop/browser storage, never clamp it durably. Mobile tabs/named 44px controls, fit/phone mode and desktop modes retain the iframe. The project toolbar owns size/build/install and comment entry; comment mode reuses that same row, replacing ordinary controls until exit; permissions use overflow, native drag/insets stay in shell. One ordinary Send, no synthetic prompt. Embedded HTML remains source while ordinary conversations retain inline HTML; other media/file actions remain. Titles prefer user, verified preview, localized untitled without rewriting drafts. Checks show actual stages/logs.

History orders by modification; rows show mark/title, status, latest verified artifact version, localized time and Continue. Search includes localized untitled. Combine owner-scoped Flower summaries (no bodies) with build activity. Input/approval outranks running; old builds do not hide active work. Distinguish preparing, queued, completed, failed, canceled and unavailable; failed reads never infer idle. Draft/installed/selected historical versions cannot substitute. Compact text/status dot wraps time on narrow screens; only Running pulses, respecting reduced motion. Visible/focused five-second refresh keeps rows/query/focus. Verified icons bind digest/authenticated URL; missing versions/icons stay neutral. Projection never writes; initialize/rename persist title.

Create is idempotent and URL-durable; authority-free IndexedDB stores unsent text, File bytes and transaction status. Await create/capture/save on departure; failure or missing bytes keeps the page and unsaved data protects unload. Bounded exact-session restart transfers drafts/files/comments/route across private origins before ACK/mount and reauthorizes reads. Never transfer grants/credentials/ports/targets or overwrite drafts on read failure. Revision-bound rename/delete await pending create; restart resumes cleanup/admission.

## Preview and installation

Read canonical SDK action state before mounting. Missing startup grants show localized View permissions and Check again; distinguish policy/disabled/package/unavailable without implying consent fixes prohibitions. Collapse technical details; use localized names for known Flower grants. Card motion is 180 ms/5 px unless reduced, with scrolling diagnostics and 44 px coarse controls.

Review targets exact workspace/preview instance. On close, finish any earlier inventory read and request a fresh one. Continue only for the same selected artifact/generation with admitted access. Failures stay unknown with Retry; cancellation keeps draft/card. Running preview retains frame/input. No implicit grant, replay or second availability source.

More > Capabilities explicitly reads selected preview, cancellably. Separate undeclared methods, missing grants, unavailable contracts/adapters and policy blockers. No blockers proves admission only. Failure clears stale results; unapplied has its own empty state. Close/hide/workspace/artifact changes fence reads. Fixed-footer permissions uses returned preview target only, never installed fallback. No grant, reload or turn.

The isolated sandbox survives conversation loading. Follow latest auto-applies verified builds through unsaved-close review; failed builds keep the last good frame and diagnostics. Build/version/time selector moves to More when narrow. Persist exact history without rewriting source. Defer auto-apply for comments, install review, unknown effects or hiding. Cancel pins current; failed apply pauses target. Serialize and persist before apply; reconcile lost replies without fallback/replay. Fresh container per artifact/generation; after close and failed update, reread authority before reopen. Back/Forward await close and persistence.

Install/Update review binds displayed immutable bytes and selected grants to the formal instance, pausing auto-apply. Preview grants stay independent. Installed Open rechecks inventory; missing access opens exact trusted permission review, unlike denied/disabled/unavailable. Preserve project/owner/package across reads; grants start no turn. Conflicts offer explicit Flower repair via outbox without replacing composer or instance action. Changed release bytes require higher SemVer. Equal metadata cannot restart feedback. Reload reconciles original install; unknown blocks replacement, committed survives inventory failure, and confirmed absence/uncommitted requires fresh review.

## Visual comments

[Plugin visual comments](plugin-visual-comments.md) owns capture, grouped regions,
editing, motion, cancellation and model-bound submission. Preview geometry and
the running iframe remain stable throughout review.

## Decoration

Empty preview cycles dots, die, brush and weather on the stationary lattice, without moving captions or adding panels. Use muted theme colors and coherent depth/timing. Decoration never implies progress, receives input or enters the accessibility tree. Hide/offscreen/inactive/failure pauses; reduced motion/forced colors uses static dots. Hover light ignores touch/pen and clears on leave/drag/scroll/blur/lifecycle. Sandbox content takes precedence.

# Boundaries

Delete awaits preview close/revocation/platform removal; canceled close preserves drafts, rejected delete reopens fresh preview only while active. Retire SDK before routes. Management grants no execution. Global placement covers Settings/confirmations, not ordinary widget menus. Shared navigation and owner windows follow [Plugin Center interaction](plugin-center-interaction.md) and [plugin surfaces](plugin-surfaces.md).

# Evidence

`PluginPreviewAccess.browser.test.tsx` verifies exact permission routing, fresh-read continuation and frame retention. `TestAuthorFlowerBrowser` covers real Host/SDK first-use review, model/native approval, reload, narrow layout and separate exact installation/installed turn with a deterministic provider. No arbitrary-package claim.

`PluginCreationAnimation.browser.test.tsx` covers decorative geometry/motion. Workspace/library tests cover drafts, review and status; `TestPluginDraftHistoryShowsCanonicalWorkWhileKeepingLatestBuildVersion` checks canonical status over HTTP. Shell tests qualify guarded navigation; [creation-model qualification](../ai/flower-plugin-generation.md) separately checks model execution.
