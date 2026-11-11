---
type: UI Contract
title: Plugin Center interaction
tags: [ui, plugins, plugin-center, workbench, accessibility]
lifecycle: contract
reviewed_at: "2026-11-10"
---
# Summary

Redeven owns retained Center navigation/search/filter/selection/scroll; Floe owns dialogs/presence/input. Authoring starts with centered composer and quiet canvas. Existing search, selection and preview state survive navigation. Installing and configuring a plugin keep distinct owners and explicit resource identity. Building a candidate retains the current preview and drafts. Explicit application changes the frame; discovery and navigation do not authorize plugin execution.

# Contract

## Management

The primary toolbar uses equal 32px desktop control heights and 44px compact targets. The discovery sort occupies one stable slot across Discover, Installed and Updates; inactive sorting is invisible and cannot receive focus. Switching committed tabs, changing category filters, refreshing counts and localized labels must preserve toolbar height and content origin. Never insert loading text into the toolbar flow. Browser acceptance waits for the committed panel, not only the optimistic tab highlight.
Applications uses Floe's bounded viewport portal above retained windows, anchored to the original trigger; Workbench retains local Dock material. Launching never remounts/reparents documents. Center is a lazy retained Applications page, not new Activity item/modal/drawer. It fills existing content/chrome; mode changes resize the same page. Back returns to prior surface; shell navigation leaves; Escape closes narrow details/nested dialogs. Preserve search/filter/selection/scroll through history/navigation.

Center owns catalog/install/update/remove; exact installed/preview configuration opens global Settings then returns. Lock/recovery hides retained pages for unlock; covered content remains mounted/inert, yielding Flower/plugin windows. Open never leaves Center: card, detail and Launcher opens while Center is current use a Center-owned window in Activity and Workbench. Success, failure, repeated opens, delayed completion and startup/mode restoration cannot dismiss Center. Only explicit Back or destination navigation leaves it. Settings gates input/portals through exit; global confirmations sit outside transformed/inert Workbench ancestors.

Use released controls/cards/Tags/fills, no resting contours/lift/custom shadows. Floe owns focus/busy/disabled/Tabs/modal sizing. Keep primary details/actions outside scroll and disclose evidence. Source tabs equal width with ellipsis/full names; mobile targets>=44px. Progress never moves cards; long locales/themes/reduced motion remain usable. Filters retain identity; refresh stays outside grid. Card/detail pin state uses only a filled accented icon, without resting background, border or shadow. Ghost-button hover, keyboard focus, pressed state and mobile hit areas remain intact.

Directory cards group icon/name/source on one identity row with publisher beneath; a wrapping two-line summary precedes a fixed-height metadata lane and actions. Discovery shows adoption/version; installed items prioritize state/version with adoption available in details. Passive evidence reconciles cards by inventory identity, preserving their nodes, keyboard focus and position without replaying entrance motion. Below1024px search, icon-only sorting and filters share one row; sorting exposes its current choice in the tooltip and menu checkmark. Below544px Add plugin is a quiet horizontal action. No loading copy creates extra layout rows.

## Creation and persistence
Creation/history are addressable lazy content with shell chrome, awaiting authenticated readiness. Dedicated threads stay outside ordinary lists; Back traverses detail→history→Center. Resize stable container/iframe across modes; ordinary Flower stays retained/hidden. Navigation awaits close/persistence and respects cancel. One ordinary Send; no synthetic creation prompt. Refresh preserves embedded selection.

Settings, the Applications panel and the independent environment launcher preserve creation/history; opening them never invokes creation's leave review. All Settings entry paths follow the [retained overlay contract](runtime-settings.md). Actual built-in or pinned-plugin navigation owns save/close review, including mobile sidebar changes: pending or canceled review retains the page and sidebar state.

Opening the empty creation page presents the introduction over Floe's 200ms base duration and ease-out; the composer follows by 40ms, finishing within 240ms. A single 4–6px settle and opacity reveal leave the canvas, toolbar and layout stationary. Input stays interactive throughout; no remount, focus transfer, blur, scale, or persistent transformed ancestor. Visible entry owns the animation, including delayed Flower readiness; ordinary typing/save/metadata updates cannot replay it. Hidden or started workspaces cancel it. Reduced motion presents the complete resting layout immediately.

After Send conversation width defaults280–328px; released keyboard/drag separator permits280–720px while reserving360px canvas. Save preference through Desktop bridge/browser storage without overwriting on clamp. Mobile uses tabs/named44px pane controls. Fit/phone resize same iframe. One toolbar owns sizing/comments/build/install; low-frequency permissions use overflow. Only shell header owns native drag/insets.

Embedded HTML remains source, other media/file actions remain usable; other conversations keep inline HTML. Titles prefer user, then verified preview, then localized untitled without draft rewrites. Checks expose actual stages/logs.

Cards use13px titles/12px summaries-padding/32px icons without status growth or duplicate refresh. Managers see Add plugin only in unfiltered installed/discovery grids including empty, not loading/error/update. Published menu routes creation, marketplace with cleared filters, or source review and restores focus.

History is bounded, modification-ordered with mark/title/localized time/Continue and localized-untitled search. Refresh retains records/query with explicit states. Verified artifact icons bind digest/authenticated URL before installation; absent icons are neutral. Five-second visible/focus refresh preserves keyed focus/composer. Initialize/rename persist title; legacy verified names project without durable rename.

Create is idempotent and URL-durable. Authority-free IndexedDB stores unsent text/File bytes with transaction status. Navigation awaits create/capture/save; errors/missing bytes retain page. Uncommitted snapshots protect unload. Restart flushes bounded exact-session drafts/files/comments/route across private origins, restoring before ACK/mount then authorizing reads. Never transfer grants/credentials/ports/targets or replace on failed read. Revision-bound rename/delete await the same pending create; restart resumes cleanup/admission.

## Preview and installation
Released isolated author sandbox survives conversation loading. Successful builds auto-apply by immutable artifact ID through normal unsaved close review. A compact selector lists build numbers, package versions and localized times; narrow layouts move it into More actions. Historical selection pins the exact artifact in authenticated workspace-local client storage; Follow latest resumes. Selection never rewrites source. Comment editing, install review, unknown installation outcomes and hidden workspaces defer automatic changes. Canceled automatic close pins the displayed version; failed apply pauses that target. Accepted selection persists before apply; lost responses reconcile without silently resuming latest or repeating a confirmed switch. New arrivals reconcile serially. Failed build keeps good preview/accessible diagnostics. Every artifact/platform generation gets a fresh container even for equal bytes. Confirmed close plus failed update rereads authority before reopening; canceled close keeps original. Back/Forward await close/persistence. Open installed retains author route/composer/thread/preview and opens a separate creation-owned surface; stale/missing targets fail in place.

Primary action is Install, Update for a different displayed artifact, Open for that exact installed artifact. Inspect only the displayed immutable bytes against the formal instance; automatic preview changes pause during review and installation. Conflicts offer explicit localized Flower repair via outbox; preserve composer and overflow Open. New builds cannot replace reviewed bytes. Metadata/draft observers preserve composer; equal scope/revision cannot restart save feedback. Changed release bytes require higher SemVer.

Reload reconciles original install identity; unknown blocks replacement. Committed installation survives inventory-read failure; later artifacts update that instance. Only authoritative not_committed permits fresh review. Installation and grants remain separate.

## Decoration
Stationary two-scale lattice/traveling theme illumination under type specimen, three samples, strokes/chart; neutral ink plus one warm accent, no fake window/paper/cursor. Four-second clip/opacity reveal-hold-dissolve changes ink only. Actual status is separate, never inferred progress. Hidden/inactive/failure pauses; reduced-motion/forced-colors is static/fully inked. Pointer illumination settles then stops; leave/drag/scroll/blur/lifecycle clears it. Touch/pen has no hover. Decoration intercepts no input and yields to sandbox.

## Comments and recovery
Released same-channel context-menu callbacks supply reviewed artifact/generation/frame and normalized geometry, never cross-origin DOM. Noninteractive pin/outline plus measured/clamped Floe popover retain anchor; busy Send keeps height. Publish a fresh selection, cleared invalidation and preview visibility together before capturing its anchor, including when retargeting an open stale comment. Edge avoidance keeps the editor beside the pin within the canvas. Provide keyboard/whole-preview alternatives and44px controls, without permanent cover/header. Comments open preview; accepted submission returns conversation without iframe unmount. New text during Send keeps editor open; close retains text/focus.

Same-thread durable outbox queues independently of ordinary composer, including active runs. Submit only explicit reviewed visual context; repair/comments inherit no unrelated files/references. Pending/unknown never resubmits; handler/storage/permission/input/admission guards apply. Selectors/text are untrusted; source editing/build approval and installation remain explicit. Persist only authenticated-draft text; navigation/reload/replacement/resize/app input invalidates selection, not text. Send rechecks identity. Persistence errors block unsafe leaving; deletion clears snapshots after close.

Details discovers retained data read-only, even while enabled. Date/instance suffix identifies recovery; Disable and continue requests exact Host review with retention warning. No automatic enable/hash wall. Bind owner/instance/current RW-admin rights. Refresh retains review, close aborts reads. Unknown recovery checks status; unknown disable rereads inventory without repeating writes. Completed recovery survives list failure. Native radios/Floe Dialog own focus/isolation/keyboard and mobile targets.

# Boundaries

Delete awaits preview close/revocation then platform removal. Canceled close preserves drafts; rejected delete restores fresh preview only while active. Retire SDK before routes. Management grants no execution. Global placement covers confirmations/Settings, not ordinary widget menus.

# Evidence

November9 isolated production Desktop verified placements, Settings return, search, Back/Escape, history and narrow details, not model/plugin execution. Browser fixtures cover geometry/authority/preview/comments; IndexedDB/outbox tests cover drafts/lost receipts. scripts/check_plugin_creation_model.mjs qualifies actual generation/apply/install/restart/delete. Admission-only runtime continuity certifies Files/Terminal/composer only. Retained-data fixtures cover exact commits, unknown outcomes, authority, locales and focus.

November9 preview-history acceptance consumes published ReDevPlugin3.25.1 and Floe0.101.14. Real Host/sandbox tests verify fresh-origin automatic replacement, lower- and same-version history, persisted selection and mobile Follow latest. Native Desktop restores a retained generated project, switches the actual UI to its older artifact, retains it after reload, returns to latest and opens the installed timer without losing authoring. Card/details pins have transparent resting backgrounds, zero borders/shadows and filled icons in both themes; reload retains the pin. Native cleanup reports no remaining owned processes. These checks complement90 browser assertions and99 unit/localization assertions; they do not establish build-phase streaming.

The complete real-model run generated a runnable timer, submitted a native right-click comment through the same Flower thread, automatically displayed its revision, restored historical UI across reload, installed the displayed artifact, restarted the product and reopened the formal plugin. Chinese desktop/mobile comment controls and unsent composer text remained usable. Deleting the creation project preserved the installed timer; pin persistence and timer interaction passed afterward. The run recorded no page errors, stopped its runtime, removed temporary credentials and verified the source profile unchanged.
