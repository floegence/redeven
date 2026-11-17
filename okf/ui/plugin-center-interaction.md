---
type: UI Contract
title: Plugin Center interaction
tags: [ui, plugins, plugin-center, workbench, accessibility]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Redeven owns retained Plugin Center navigation, search, selection and authoring; Floe owns shared surfaces, presence and input. Discovery/navigation grant no execution. Candidate builds preserve previews/drafts, and application changes use explicit immutable identity and close review. Installation, configuration and recovery retain separate owners.

# Contract

## Management and navigation

Center is a lazy retained Applications page using shell chrome, not another Activity item/modal/drawer. A persistent, borderless text return control above the management toolbar names the current workspace (Back to Workbench/Activity), including compact layouts and details. Back reveals the retained canvas/page and focuses its current visible plugin entry, falling back to the content host; never focus an entry from another hidden mode. Selecting the already-current shell mode also returns to its workspace and keeps focus on that mode tab. Creation departure still awaits save/leave review. Switching to the other mode resizes the same plugin content. Shell destination navigation leaves; Escape closes narrow details/nested dialogs. Preserve canvas viewport/windows/drafts and Center search/filter/selection/scroll without remount, layout travel or a new transition layer. Lock/recovery keeps covered pages mounted/inert and yields windows. Global Settings/confirmations sit outside transformed/inert Workbench ancestors and gate input/portals through exit.

Applications uses Floe's bounded trigger-anchored viewport portal; Workbench keeps local Dock material. Documents never remount/reparent on launch. Hover opens Applications without focus/navigation. The measured trigger-panel corridor permits traversal both ways; leaving removes hover immediately, without delay/exit layer. Focused controls/nested menus retain interaction; outside click, external iframe entry, blur or hiding dismisses it. Click/Enter opens the remembered plugin destination (default Center), idempotently if current; Arrow Down opens the positioned keyboard launcher. Touch navigates via plugin tab and opens Applications through More→Plugins. Mobile actions await presence before focus/navigation. Floe supplies button refs/geometry; Redeven owns actions.

Center owns catalog/install/update/remove; exact installed/preview configuration uses global Settings and returns. Card/detail/Launcher Open while Center is current creates a Center-owned window in either mode. Success, failure, repeats, delayed completion, startup and mode restoration cannot dismiss Center; only explicit destination navigation/Back leaves. Opening installed from creation similarly retains its route/composer/thread/preview and opens a separate creation-owned surface; stale targets fail in place.

Use published controls/cards/Tags/fills without resting contours/lift/shadows. Desktop controls are 32px, compact targets 44px. Sorting occupies one stable toolbar slot across Discover/Installed/Updates; inactive sort is invisible/unfocusable. Committed tab/filter/count/locale changes retain toolbar height/content origin; no loading row. Wait for committed panels in acceptance. Source tabs are equal-width, truncate with full names available. Primary detail actions stay outside scroll; evidence is disclosed. Pin state is a filled accented icon only; preserve ghost hover/focus/pressed/hit area.

Cards group icon/name/source, publisher below, two-line summary and fixed metadata/actions. Discover shows adoption/version; Installed prioritizes state/version with adoption in details. Reconcile by inventory identity to preserve nodes/focus/position without replayed entrance. Below 1024px search/icon sort/filters share a row; sort tooltip/menu identifies selection. Below 544px Add plugin is a quiet horizontal action. Managers see Add only in unfiltered discovery/installed grids, including empty, never loading/error/Updates. Menu routes creation, cleared-filter market or source review and restores focus. Refresh stays outside grids.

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

## Decoration and recovery

Decoration is a stationary two-scale lattice with theme illumination/type specimen/three samples/strokes/chart, neutral ink and one warm accent; no fake window/paper/cursor. Four-second clip/opacity reveal-hold-dissolve changes ink only, never implies progress. Hidden/inactive/failure pauses; reduced-motion/forced-colors is static. Pointer illumination settles/stops; leave/drag/scroll/blur/lifecycle clears; touch/pen has no hover. It intercepts no input and yields to sandbox.

Details discovers retained data read-only even when enabled; date/instance suffix identifies recovery. Disable and continue requests exact Host review with retention warning, never auto-enables or hides behind hashes. Bind owner/instance/current RW-admin authority. Refresh retains review; close aborts reads. Unknown recovery checks status; unknown disable rereads inventory without repeating writes. Committed recovery survives list failure. Native radios/Floe Dialog own isolation/focus/keyboard/mobile targets.

# Boundaries

Delete awaits preview close/revocation/platform removal; canceled close preserves drafts, rejected delete reopens fresh preview only while active. Retire SDK before routes. Management grants no execution. Global placement covers Settings/confirmations, not ordinary widget menus.

# Evidence

`EnvAppShell.flowerCompanion.browser.test.tsx` reproduces and verifies explicit Workbench return, mode re-selection, current-mode focus and creation leave review. `PluginCenterWorkbench.browser.test.tsx` covers retained page state and nested input ownership; `PluginMarketplaceLayout.browser.test.tsx` covers readable localized return controls, compact targets and stable toolbar geometry.

November 9–14 published Floe/ReDevPlugin browser and native Desktop qualification covered retained navigation, hover corridors/immediate dismissal, focus/mobile handoff, toolbar geometry, exact historical preview/reload/Follow latest, pin styling and cleanup. `check_plugin_creation_model.mjs` generated/revised/installed/restarted a real timer via native comments; deleting its creation retained the installed timer. No page errors; owned processes/temporary credentials were removed and source profile unchanged. IndexedDB/outbox fixtures cover lost receipts; recovery fixtures cover exact commits/authority/locales. Navigation-only fixtures establish no model execution or build-stage streaming. Git retains detailed run inventories.
