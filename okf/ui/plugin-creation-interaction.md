---
type: UI Contract
title: Plugin creation interaction
tags: [ui, plugins, authoring, drafts, preview]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Plugin creation preserves durable drafts, exact preview identity and explicit installation review. The shell owns shared workspace/ancestor navigation through the same departure guard; authoring owns project state, persistence, preview and comments.

# Contract

## Creation and durable drafts

Creation/history are addressable lazy pages awaiting authenticated readiness, with dedicated threads excluded from ordinary lists. Back traverses detail→history→Center; ordinary Flower remains retained/hidden. Actual navigation awaits close/persistence and cancel retains page/mobile sidebar. Settings, Applications and the independent environment launcher never invoke creation leave review; all Settings paths obey [overlay retention](runtime-settings.md).

One environment/renderer-source record stores remembered Center/history/new/exact-draft and whether current, surviving Desktop loopback-port changes. Accepted navigation updates it; leaving preserves destination; cancellation does not update. Startup restores current plugin page, with explicit draft URL/restart draft taking precedence. Standalone service/document windows do not restore it. Missing drafts keep exact identity/error/back. The record carries no content, execution or authority.

Empty-page entry uses Floe's 200ms ease-out, composer 40ms later, finishing within 240ms; one 4–6px opacity/settle affects no canvas/toolbar/layout. Input remains interactive: no remount/focus transfer/blur/scale/persistent transformed ancestor. Visible entry includes delayed readiness; typing/save/metadata cannot replay it. Hidden/started workspaces cancel; reduced motion is immediate.

After Send, conversation defaults 280–328px; published keyboard/drag separator allows 280–720px while reserving 360px canvas. Persist user preference through Desktop/browser storage, never clamp it durably. Mobile tabs/named 44px controls, fit/phone mode and desktop modes retain the iframe. The project toolbar owns size/build/install and comment entry; comment mode reuses that same row, replacing ordinary controls until Done; permissions use overflow, native drag/insets stay in shell. One ordinary Send, no synthetic prompt. Embedded HTML remains source while ordinary conversations retain inline HTML; other media/file actions remain. Titles prefer user, verified preview, localized untitled without rewriting drafts. Checks show actual stages/logs.

History is bounded/modification-ordered with mark/title/localized time/Continue and localized untitled search. Visible/focused five-second refresh preserves keyed rows/query/composer. Verified artifact icons bind digest/authenticated URL; absent is neutral. Initialize/rename persist title; legacy verified names project without writes.

Create is idempotent/URL-durable. Authority-free IndexedDB stores unsent text/File bytes and transaction status. Navigation awaits create/capture/save; failures or missing bytes retain page, and uncommitted snapshots protect unload. Bounded exact-session restart handoff flushes drafts/files/comments/route across private origins, restores before ACK/mount, then authorizes reads. Never transfer grants/credentials/ports/targets or replace drafts after failed reads. Revision-bound rename/delete await the same pending create; restart resumes cleanup/admission.

## Preview, install and comments

More > Capabilities opens an explicit, cancellable read of the current preview.
The dialog distinguishes absent method declarations, missing permissions,
unavailable contracts/adapters and policy blockers. No observed blocker means
only admission facts; it does not assert model or application success. A failed
read removes stale results and offers Retry; an unapplied preview has its own
empty state. Closing, hiding, changing workspace or applying another artifact
invalidates pending results. The fixed-footer View permissions action uses the returned exact preview
settings target, never an installed-instance fallback. This read grants nothing
and does not reload the plugin frame or start a conversation.

Published isolated author sandbox survives conversation loading. Successful builds auto-apply immutable artifact IDs through normal unsaved-close review; failed builds retain good preview/diagnostics. Selector shows build/version/localized time, moving into More on narrow screens. Historical selection pins exact artifact in authenticated workspace-local storage; Follow latest resumes. Selection never rewrites source. Comment editing, install review, unknown outcomes and hidden workspaces defer automatic changes. Canceled automatic close pins current; failed apply pauses its target. Persist selection before apply; reconcile lost responses without latest fallback or repeated confirmed switches. Serialize arrivals. Every artifact/platform generation gets a fresh container even for equal bytes. Confirmed close followed by failed update rereads authority before reopening; canceled close retains original. Back/Forward await close/persistence.

Primary action is Install, Update for a different displayed artifact, Open for exact installed artifact. Review only displayed immutable bytes against the formal instance; pause automatic preview changes through review/install. Conflicts offer explicit localized Flower repair via outbox, preserving ordinary composer and overflow Open. New builds cannot replace reviewed bytes. Equal metadata/scope/revision cannot restart save feedback. Changed release bytes require higher SemVer. Reload reconciles original installation; unknown blocks replacement, committed install survives inventory failure and later builds update that instance. Only authoritative not_committed permits fresh review. Grants remain separate.

[Plugin generation](../ai/flower-plugin-generation.md) owns annotated screenshot delivery; the [host boundary](../architecture/redevplugin-boundary.md#frozen-visual-comments) owns trusted selection events, immutable image/DOM coordinates and capture validation. Selection reveals the preview and opens Floe's clamped comment card near the selected point or image region, without remounting its iframe. Busy Send preserves card height. Accepted submission returns narrow layouts to the conversation.

A labeled action in the existing project toolbar enters comment mode explicitly; restored drafts remain inactive until resumed. Live mode shows the matching DOM outline, tag and dimensions before selection. Live inspection, image selection, numbered markers, resize handles, panning and review buttons keep the arrow cursor; text editors retain their normal caret. Inspection retains input interception and the arrow during screenshot acquisition and image decode; further live selections are ignored after capture. Exiting mode restores application input and its cursor. Captured review identifies its frozen image, with undo, redo, cancel all and done available in the header; detailed review also exposes recovery controls. Done restores application input while keeping all placed drafts, including unwritten comments. Cancel all restores live inspection and can be undone. Structural history is bounded to 20 in-memory snapshots; undo/redo preserves current descriptions on surviving comment identities, while typing keeps native editor undo. Cancellation fences pending capture results. No separate comment row consumes preview height. The existing header keeps 44px desktop / 48px narrow height; retained ordinary and review controls crossfade in place and inactive controls are inert. The iframe retains its exact geometry across entry and exit.

Comment visuals use Floe motion tokens and shared floating presence. Cards retain their last visible content through exit rather than disappearing on unmount; moving between selected objects interpolates card position. Hover outlines stay mounted and interpolate geometry in 100ms. Frozen images decode before presentation; thumbnail updates retain the preceding annotated image until the next export is ready. Contextual canvas guidance fades in when relevant. Reduced-motion preferences remove these transitions. Animation never changes input ownership or screenshot inclusion.

Every placed point or region is an independent draft, even before its description is written. Closing a card or leaving comment mode preserves it; removal, undo and cancel all are explicit. Users can mark several locations first and then fill their descriptions through numbered pins or the review list. All descriptions must be complete before Send. The compact card shows a selected-object thumbnail, input and actions; Add comment remains available without text and closes the card so the next point or region is placed directly on the same frozen canvas. Only a retained draft without any annotation receives its first region instead of appending a comment; its text is preserved. The header comment count and thumbnail open detailed review, which supports selecting, editing, adding, deleting, retaking, zooming and panning. Coordinates stay in tooltips; version and zoom belong to detailed review. Cancel all remains visible during screenshot acquisition and prevents late capture results from restoring discarded work. Mobile recovery controls use 44px targets.

Same-thread durable outbox queues independently of ordinary composer, including active runs. Submit only explicitly reviewed visual context; repair/comments inherit no unrelated resources. Unknown/pending never resubmits; permission/storage/input/admission guards apply. Selectors/text remain untrusted and source/build/install approval stays explicit. Persist only authenticated-draft text. Live hover invalidates on frame/geometry changes. Captured comments retain their historical image and artifact identity through resize, close and reload; Send uses those exact bytes and matching numbered references, never silently retargets the latest preview. Persistence errors block leaving; deletion clears snapshots after close.

## Decoration

The empty preview keeps its stationary two-scale lattice and theme illumination. Four colored decorative scenes cycle in order: three dots appear and fill, a six-faced die tumbles to a randomized resting orientation, a brush draws a curve and underline, and sunshine becomes cloud/rain with a soft lightning accent before clearing. One 24-second CSS timeline uses six-second slots and overlapping 600ms rotation/opacity transitions; the caption and canvas geometry remain fixed. Colors derive from theme tokens. This is decoration, never build progress or a simulated application. Hidden/offscreen/inactive/failure pauses all artwork without resetting the scene; reduced motion and forced colors show static filled dots. Pointer illumination settles/stops; leave/drag/scroll/blur/lifecycle clears; touch/pen has no hover. Decoration is hidden from assistive technology, intercepts no input and yields to the sandbox.

# Boundaries

Delete awaits preview close/revocation/platform removal; canceled close preserves drafts, rejected delete reopens fresh preview only while active. Retire SDK before routes. Management grants no execution. Global placement covers Settings/confirmations, not ordinary widget menus. Shared navigation and owner windows follow [Plugin Center interaction](plugin-center-interaction.md) and [plugin surfaces](plugin-surfaces.md).

# Evidence

`PluginCanvasWorkflow.browser.test.tsx` verifies placing multiple unwritten WebGL image regions, later description entry, recovery, persistence, mobile layouts and model-visible image/metadata correspondence; `TestAuthorCommentInteractionBrowser` verifies real Host DOM hover, pointer selection, intermediate motion frames, stable iframe geometry, reduced motion and the model-bound submission payload through the product UI (fixture submission callback). `PluginCreationAnimation.browser.test.tsx` checks carousel overlap/wrap, drawing and weather ordering, randomized dice settling, stable geometry and live static preferences in the browser. `PluginCreationWorkspace.browser.test.tsx` covers draft persistence, preview revision/install review, comments and cancellation; `PluginDraftLibrary.browser.test.tsx` covers keyed history, refresh/search and compact layout. Shell browser tests cover direct workspace/ancestor navigation through the registered creation guard. Navigation-only fixtures establish no model execution or build-stage streaming. The real creation-model runner described by [Flower plugin generation](../ai/flower-plugin-generation.md) separately qualifies model execution and installed surfaces.
