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

After Send, conversation defaults 280–328px; published keyboard/drag separator allows 280–720px while reserving 360px canvas. Persist user preference through Desktop/browser storage, never clamp it durably. Mobile tabs/named 44px controls, fit/phone mode and desktop modes retain the iframe. One toolbar owns size/comments/build/install; permissions use overflow, native drag/insets stay in shell. One ordinary Send, no synthetic prompt. Embedded HTML remains source while ordinary conversations retain inline HTML; other media/file actions remain. Titles prefer user, verified preview, localized untitled without rewriting drafts. Checks show actual stages/logs.

History is bounded/modification-ordered with mark/title/localized time/Continue and localized untitled search. Visible/focused five-second refresh preserves keyed rows/query/composer. Verified artifact icons bind digest/authenticated URL; absent is neutral. Initialize/rename persist title; legacy verified names project without writes.

Create is idempotent/URL-durable. Authority-free IndexedDB stores unsent text/File bytes and transaction status. Navigation awaits create/capture/save; failures or missing bytes retain page, and uncommitted snapshots protect unload. Bounded exact-session restart handoff flushes drafts/files/comments/route across private origins, restores before ACK/mount, then authorizes reads. Never transfer grants/credentials/ports/targets or replace drafts after failed reads. Revision-bound rename/delete await the same pending create; restart resumes cleanup/admission.

## Preview, install and comments

Published isolated author sandbox survives conversation loading. Successful builds auto-apply immutable artifact IDs through normal unsaved-close review; failed builds retain good preview/diagnostics. Selector shows build/version/localized time, moving into More on narrow screens. Historical selection pins exact artifact in authenticated workspace-local storage; Follow latest resumes. Selection never rewrites source. Comment editing, install review, unknown outcomes and hidden workspaces defer automatic changes. Canceled automatic close pins current; failed apply pauses its target. Persist selection before apply; reconcile lost responses without latest fallback or repeated confirmed switches. Serialize arrivals. Every artifact/platform generation gets a fresh container even for equal bytes. Confirmed close followed by failed update rereads authority before reopening; canceled close retains original. Back/Forward await close/persistence.

Primary action is Install, Update for a different displayed artifact, Open for exact installed artifact. Review only displayed immutable bytes against the formal instance; pause automatic preview changes through review/install. Conflicts offer explicit localized Flower repair via outbox, preserving ordinary composer and overflow Open. New builds cannot replace reviewed bytes. Equal metadata/scope/revision cannot restart save feedback. Changed release bytes require higher SemVer. Reload reconciles original installation; unknown blocks replacement, committed install survives inventory failure and later builds update that instance. Only authoritative not_committed permits fresh review. Grants remain separate.

[Plugin generation](../ai/flower-plugin-generation.md) owns annotated screenshot delivery. Same-channel context menus supply reviewed artifact/generation/frame/normalized geometry, never cross-origin DOM. Publish new selection, cleared invalidation and visibility together before measuring its anchor. Noninteractive pin/outline and clamped Floe popover remain beside the point; busy Send preserves height. Keyboard/whole-preview alternatives and 44px controls avoid permanent canvas chrome. Opening comments reveals preview; accepted submission returns conversation without unmount. New text during Send keeps editor open; close retains text/focus.

Same-thread durable outbox queues independently of ordinary composer, including active runs. Submit only explicitly reviewed visual context; repair/comments inherit no unrelated resources. Unknown/pending never resubmits; permission/storage/input/admission guards apply. Selectors/text remain untrusted and source/build/install approval stays explicit. Persist only authenticated-draft text. Navigation/reload/replacement/resize/app input invalidates selection, not text; Send rechecks identity. Persistence errors block leaving; deletion clears snapshots after close.

## Decoration

Decoration is a stationary two-scale lattice with theme illumination/type specimen/three samples/strokes/chart, neutral ink and one warm accent; no fake window/paper/cursor. Four-second clip/opacity reveal-hold-dissolve changes ink only, never implies progress. Hidden/inactive/failure pauses; reduced-motion/forced-colors is static. Pointer illumination settles/stops; leave/drag/scroll/blur/lifecycle clears; touch/pen has no hover. It intercepts no input and yields to sandbox.

# Boundaries

Delete awaits preview close/revocation/platform removal; canceled close preserves drafts, rejected delete reopens fresh preview only while active. Retire SDK before routes. Management grants no execution. Global placement covers Settings/confirmations, not ordinary widget menus. Shared navigation and owner windows follow [Plugin Center interaction](plugin-center-interaction.md) and [plugin surfaces](plugin-surfaces.md).

# Evidence

`PluginCreationWorkspace.browser.test.tsx` covers draft persistence, preview revision/install review, comments and cancellation; `PluginDraftLibrary.browser.test.tsx` covers keyed history, refresh/search and compact layout. Shell browser tests cover direct workspace/ancestor navigation through the registered creation guard. Navigation-only fixtures establish no model execution or build-stage streaming. The real creation-model runner described by [Flower plugin generation](../ai/flower-plugin-generation.md) separately qualifies model execution and installed surfaces.
