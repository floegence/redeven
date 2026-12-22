---
type: Interaction Contract
title: Project workspace interaction
tags: [projects, flower, ui]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Open the [manager](project-management.md) chat directly. Choose role conversations on the left; inspect work and resources on the right. Preserve drafts, focus and live sessions across layouts. [Project scope](project-workspaces.md) determines membership and authority. Review deliveries before applying patches. Distinguish the role’s chat model from its Worker and explain local CLI permissions.

# Contract

## Entry and layout

Open the most recently updated active Project. Keep archived Projects out of the switcher. Offer archive search, read-only inspection and explicit restoration at the selected revision. After archiving, select the next active Project or offer creation and archive access. Replace the archived composer with a read-only notice. Ignore stale responses and distinguish selection, focus and hover.

Align chat and sidebar headers. Keep creation and Roles/Features by the switcher. Pin repositories, materials, Automations, Apps, Terminal and Settings below Roles only. Align rows at minimum width.

Keep an accessible heading. Repeat identity only when scrolling, folding, filters or drawer mode hide the selected row. Preserve drafts, alerts and actions.

Use full-row selection, creation beside search and disclosure only for parents. Load work before prompts.

In writable manager drafts without work, greet by Project name without persisting. Offer clarification or planning from the description. Fill and focus only blank drafts. Never auto-send, call a model or create a thread. Anchor the composer through first turn and review.

Expand one collection inline with counts, names and direct add dialogs. Its heading opens the panel and collapses choices. Escape restores focus. Keep repositories, materials and services (infrastructure, extensions, Apps, channels) available alongside Redi setup or diagnostics.

Align progress above the composer's left edge. Replace it with pending questions until execution resumes. Keep the [answer before the final reply](../ui/flower-timeline-ordering.md). Shell attention spans chats.

No repository selector or dispatch form. List roots first in [references](../ui/flower-composer-references.md). A single explicit @ reference may set the initial directory. Never infer a checkout from item selection, order or history. Restore drafts by role or continuation ID without sending or stealing focus.

## Companion panels

Shortcuts open tabs directly. Automations and Apps keep actions in the tab. Other shortcuts offer a separate scrolling list above the buttons. Omit duplicate actions. Arrow Up enters the list. Repeat or Escape folds it, keeping the tab. Fold on tab change or permission loss. In drawers use full-width tabs with actions.

Separate Terminal from checkout launch. Show group creation until saved. Share panels with Features. Keep inactive tabs inert. Preserve chat, references, settings edits and shells. Clear tabs on Project change.

Align tabs with the chat header. Drag or use Alt+Shift+Left/Right to reorder open tabs without changing selection or moving live panels. Escape cancels a drag or hides the pane. Delete closes and focuses a neighbor in the new order, then source or chat. On narrow screens cover chat and offer Back.

## First delivery

Roles may answer, clarify or [propose a change](project-management.md#reviewed-development). Review goal, recipient, criteria, repository, commit, Worker and routing reason, data access and expiry above the composer. Show Redi and Worker models separately, including the CLI default when no Worker model is pinned. Blocked proposals allow repair or dismissal. Decline this proposal or approve one linked item; reconcile lost receipts with the same request and key. A completed turn proves neither dispatch nor acceptance.

Show the latest attempt's patch and independent check. Require separate target confirmation before applying. Never retry an unknown write. On confirmed interruption offer [handoff](project-worker-development.md#stopped-work-and-handoff) under Changes and tests. Guard unsaved text, distinguish returned edits from prior tests and confirm expired scope renewal separately. Neither handoff nor renewal starts work.

Open [channels](project-channels.md) with write and execute rights even without a model. Offer reusable accounts and manager drafts. Keep secrets in the form. Only prefill an idle, empty manager composer with a model. Retain drafts per request. Review incoming work under the pinned recipient. Preview recipient, audience, model and passages for answers; default to review. Separately preview checkout, commit, model and CLI for development. Show expiry, usage, revocation, receipt and delivery separately. Check uncertain GitHub sends by link.

## Work and focus

The role row opens the primary chat. The pencil starts an independent discussion. Disclose secondary chats and history without repeating the primary. Separate unsent drafts and explicit follow-ups. Opening a role creates no work. Allow renaming, pinning and locally archiving secondary chats. Preserve workspace, panel and focus.

Under each role show actionable, queued, running and unread Workers once per item across discussions. Keep accepted work in Work. Clip sidebar titles to one line without ellipses. Preserve row geometry, type and action space. Prioritize title and stop over elapsed time. Match panel motion and icons, respecting reduced motion. Inspection keeps the chat.

Show direct Worker handoffs beside the dispatching turn, outside folded tools. Match the authorized conversation, turn and run to queued or recorded Worker attempts, never to prose, proposals or follow-up reads. Group parallel attempts in dispatch order; clip long titles and disclose large groups. Update each entry in place. Opening it preserves the draft and selects that exact attempt in Execution, never a later retry. An unavailable attempt cannot expose another attempt’s output or controls. Worker completion is not acceptance.

Count activity and unread results without implying an overall verdict. A single Work count opens the linked item switcher. Features filters all work by role and state. Keep drafts intact. Reserve repository, criteria, related work, evidence and restricted execution for details. Open restricted execution explicitly. Ordinary continuation starts a linked draft.

Group Worker, status, duration, receipt and stop above output. Disclose start, model, PID, tools and task. Distinguish item status from numbered runs. Default to latest. List Worker, start and result per run. Switching cancels stale reads. Inspect without sending. Mark only opened updates seen. Stop only the selected live run. On refresh failure keep selection, hide live state and stop.

Show full tasks in history, 200 characters in sidebar and model summaries. Render tasks and reports as Markdown with explicit web links and no auto-loaded media. Keep exact raw reports. Flag partial capture. Decode only matching legacy command/JSON pairs.

Show available steps in start order. Update commands in place with literal output. Expand running and failed commands. Follow progress until the reader scrolls away. Offer a jump back. Put the final report first. Missing confirmation stays unconfirmed.

Search loaded roles, chats, work, Worker names/tasks and authored workflows. Temporarily expand matches. Filter live conversations by running Workers. Reset on Project change. Show non-archived workflows under authenticated authors with revision publication, not trigger state. Open only that workflow, retaining scope through history, previews and downloads.

Dock navigation without a toggle above 720px. Otherwise overlay a drawer. Escape clears filters then closes and restores focus. Preserve drafts and focus content without opening the keyboard. Drag either divider or use arrows, Home and End. Double-click or Enter resets. Save sidebar width locally and reserve chat space. Slide the right pane intact on open and close, reversible and inert on exit. Respect reduced motion. Returning to Projects restores the layout from the first frame without replaying slides or content fades.

## Editing

Use in-place dialogs even from archived Projects. Deduplicate submits, switch only on success, restore focus on cancel and keep failed input. Stack on narrow screens. Directory and Automation pickers start at the Environment root. Fill a name only if blank. Offer explicit [clone and link](project-sources.md) with parent, editable subfolder and destination preview, or save a link for later conversion. Show the checkout and offer its terminal. Manage documents in inventory and retry Apps through the shell.

Managers delegate directly or through specialists using their own [Worker settings](project-worker-routing.md). Separate chat and Worker models. Explain CLI accounts, tools, native permissions, network and access beyond the starting directory in settings, role selection, review, renewal and channel grants. Redeven never approves on the user's behalf.

List Redi first, then all supported CLIs once. Separate installation from role access. Expand a Worker to edit versioned role grants immediately, even to revoke missing tools. Preserve other capabilities and routing drafts. New grants affect new conversations. Search models on demand, support Claude aliases, retry and reset to default. Redi can follow the role model. Show the actual model and steps on work. Keep choices through shell discovery and surface errors.

Separate defaults, inheritance and limits. Show Environment-wide load, tie order and how preferences break ties. Mark fixed choices and incompatible roles. Warn before clearing overrides; restore them on cancel. Link to role access. For routing instructions show eligible Workers, length and who chooses during the turn. Preserve drafts across modes, discard on cancel. Settings makes no inference requests.

For infrastructure offer provider credentials, SSH import/manual entry, database URIs, SQLite picker and instructions alone. Suggest a first-line name; keep optional metadata collapsed. Keep expanded guides stable during catalog loads. Clear credentials on driver change, confirm SSH fingerprints before authentication, require [verification](project-sources.md#verified-connections), support reuse, recheck and confirmed removal.

Select shared skills, MCP and Redi plugins per group. Open the exact [Settings tab](../ui/runtime-settings.md), reload on return and retain pending selections. Mark inherited choices read-only in role profiles. Preserve omitted groups and offer explicit removal of unavailable pins. Apply shared choices next ordinary turn, not to restricted deliveries.

Start blank or retain separate localized drafts per specialist template. Reserve the capability column while catalogs load so the submit button stays in place. Stack fields on narrow screens. Check Redi Worker by default in each fresh draft and remember deselections independently. Save an independent role. Keep the localized manager's lead mark after renaming. Its profile is editable, not removable or disableable. Disabled specialists retain history and profile editing, not new chats or turns.

Keep portraits transparent and unframed. An empty avatar shows Redi in a jacket and tie for managers, neutral otherwise, regardless of name. Use the shared articulated portrait. Greet on arrival or focus, listen to drafts and follow the active manager conversation's confirmed Redi scene. Celebrate a witnessed completion once, not on opening history. Only the avatar picker rehearses work gestures. Idle glances and adjusting the tie never indicate work. Pause during drag and resize; stay still for reduced motion or forced colors.

Keep historical flower keys, clay-default and pixel-default. Pair 3D and pixel styles for specialists, portraits, animals and objects. Preserve identity on style change. Search localized names and specialties; shuffle within style and collection, excluding the current portrait. Escape clears search then preview. Save to persist. Avatar changes update pinned chats and Project revision, not role version or grants.

# Boundaries

Navigation, previews, templates and editors neither grant authority nor launch work. Never show one role's transcript under another or substitute a missing workflow, checkout or account.

# Evidence

- `EnvProjectsPage.browser.test.tsx` covers drafts, concurrent runs, cancellation and focus.
- `ProjectPresentation.browser.test.tsx` covers routing, themes, responsive layout, reduced motion, history, live steps, scroll control and report fidelity.
- `checkProjectWorkspace.mjs` exercises the authenticated Runtime, first turn, panel continuity and parallel Worker review.
