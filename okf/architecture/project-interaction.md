---
type: Interaction Contract
title: Project workspace interaction
tags: [projects, flower, ui]
lifecycle: contract
reviewed_at: "2026-12-22"
---
# Summary

Open the [manager](project-management.md) chat directly. Choose a role on the left; inspect work and resources on the right. Preserve drafts, focus and live sessions across layouts. [Project scope](project-workspaces.md) determines membership and authority. Review deliveries before applying patches. Distinguish the role’s chat model from its Worker and explain local CLI permissions.

# Contract

## Entry and layout

Open the most recently updated active Project. Keep archived Projects out of the switcher. Offer archive search, read-only inspection and explicit restoration at the selected revision. After archiving, select the next active Project or offer creation and archive access. Replace the archived composer with a read-only notice. Ignore stale responses and distinguish selection, focus and hover.

Align chat and sidebar headers. Keep creation and Roles/Features by the switcher. Pin repositories, materials, Automations, Apps, Terminal and Settings below Roles only. Align rows at minimum width.

Keep an accessible heading. Repeat identity only when scrolling, folding, filters or drawer mode hide the selected row. Preserve drafts, alerts and actions.

Use full-row selection, role creation beside search and disclosure only for parents. Load work before prompts.

Use the [role opening](project-role-profiles.md) for all empty chats. In a writable primary manager draft without work, greet by Project name. Offer clarification or planning from the description. Fill and focus only blank drafts. Anchor the composer through first turn and review.

Expand one collection inline with counts, names and direct add dialogs. Its heading opens the panel and collapses choices. Escape restores focus. Keep repositories, materials and services (infrastructure, extensions, Apps, channels) available alongside Redi setup or diagnostics.

Align progress with the composer. In Projects keep the ordinary editor mounted through questions, approvals and submission. Place native controls and delivery review inside the scrolling transcript. Render a [role question](project-questions.md) beside its originating turn and in the corresponding Worker detail. Share the page, answers and submission lock. Keep the [answer before the final reply](../ui/flower-timeline-ordering.md). Shell attention spans chats.

No repository selector or dispatch form. List roots first in [references](../ui/flower-composer-references.md). A single explicit @ reference may set the initial directory. Never infer a checkout from item selection, order or history. Restore each role’s draft without sending or stealing focus.

## Companion panels

Shortcuts open tabs directly. Automations and Apps keep actions in the tab. Other shortcuts offer a separate scrolling list above the buttons. Omit duplicate actions. Arrow Up enters the list. Repeat or Escape folds it, keeping the tab. Fold on tab change or permission loss. In drawers use full-width tabs with actions.

Separate Terminal from checkout launch. Show group creation until saved. Share panels with Features. Keep inactive tabs inert. Preserve chat, references, settings edits and shells. Clear tabs on Project change.

Align tabs with the chat header. Drag or use Alt+Shift+Left/Right to reorder open tabs without changing selection or moving live panels. Escape cancels a drag or hides the pane. Delete closes and focuses a neighbor in the new order, then source or chat. On narrow screens cover chat and offer Back.

## First delivery

Roles may answer, clarify or [propose a change](project-management.md#reviewed-development). Review goal, recipient, criteria, repository, commit, Worker and routing reason, data access and expiry in the conversation. Show Redi and Worker models separately, including the CLI default when no Worker model is pinned. Blocked proposals allow repair or dismissal. Decline this proposal or approve one linked item; reconcile lost receipts with the same request and key. A completed turn proves neither dispatch nor acceptance.

Show the latest attempt's patch and independent check. Require separate target confirmation before applying. Never retry an unknown write. On confirmed interruption offer [handoff](project-worker-development.md#stopped-work-and-handoff) under Changes and tests. Guard unsaved text, distinguish returned edits from prior tests and confirm expired scope renewal separately. Neither handoff nor renewal starts work.

Open [channels](project-channels.md) with write and execute rights even without a model. Offer reusable accounts and manager drafts. Keep secrets in the form. Only prefill an idle, empty manager composer with a model. Retain drafts per request. Review incoming work under the pinned recipient. Preview recipient, audience, model and passages for answers; default to review. Separately preview checkout, commit, model and CLI for development. Show expiry, usage, revocation, receipt and delivery separately. Check uncertain GitHub sends by link.

## Work and focus

The role row is its only conversation entry. Show settings and a disclosure for Workers or workflows, never a new-chat action, a thread list, a fork or a local archive. Restore only the selected role and feature. Remove obsolete pin, archive and thread selection data for the current Environment’s catalog, including archived Projects. Keep drafts, focus, panels and Project archive controls intact. Do not attach a previous version’s history while resolving the current home.

Under each role show queued, running and finished Workers once per item. Preserve their positions on completion. Clip sidebar titles to one line without ellipses. Preserve row geometry, type and action space. Prioritize title and stop over elapsed time. Match panel motion and icons, respecting reduced motion. Inspection keeps the chat.

Show direct Worker handoffs beside the dispatching turn, outside folded tools. Match the authorized conversation, turn and run to queued or recorded Worker attempts, never to prose, proposals or follow-up reads. Group parallel attempts in dispatch order; clip long titles and disclose large groups. Update each entry in place. Opening it preserves the draft and selects that exact attempt in Execution, never a later retry. An unavailable attempt cannot expose another attempt’s output or controls. Worker completion is not acceptance.

Count activity and unread results without implying an overall verdict. Use Redi’s top-right status icon beside channels to toggle a project-wide list. Prioritize decisions, unread results and running work. Keep pending requests without a unique work target separate. Show a Worker icon and task title once per item. Pair a trailing icon with a localized status and keep unread independent. Retain role and Worker names for search and accessible descriptions. Open [pending decisions](project-questions.md) and work details in place, with history within the item. The status button returns from details to the list before collapsing it. On compact screens keep the chat editor accessible below the Worker pane. Features filters all work by role and state. Keep drafts intact. Reserve repository, criteria, related work, evidence and restricted execution for details. Open a restricted execution on explicit inspection, including a pending decision for that item. Follow up in the role’s home. Link to the original role only for a matching current home.

Group Worker, status, duration, receipt and stop above output. Disclose start, model, PID, tools and task. Distinguish item status from numbered runs. Default to latest. List Worker, start and result per run. Switching cancels stale reads. Inspect without sending. Mark only opened updates seen. Stop only the selected live run. On refresh failure keep selection, hide live state and stop.

Show the work goal in the sidebar and the full task in execution history. Render tasks and reports as Markdown with explicit web links and no auto-loaded media. Keep exact raw reports. Flag partial capture. Decode only matching legacy command/JSON pairs.

Keep execution above the report throughout a run, including decoded legacy commands. Preserve step identity by sequence, update literal command output in place and expand running and failed commands. Smoothly follow changing heights until the reader scrolls away. Offer a jump back. Collapse the process in place on success with a report, retaining manual disclosure and readers inspecting history. Keep failure evidence accessible. Move focus out of collapsed controls and respect reduced motion. Missing confirmation stays unconfirmed.

Search roles, work goals, Worker names, active tasks and authored workflows. Temporarily expand matches. Filter by running Workers. Reset on Project change. Show non-archived workflows under authenticated authors with revision publication, not trigger state. Open only that workflow, retaining scope through history, previews and downloads.

Dock navigation without a toggle above 720px. Otherwise overlay a drawer. Escape clears filters then closes and restores focus. Preserve drafts and focus content without opening the keyboard. Drag either divider or use arrows, Home and End. Double-click or Enter resets. Save sidebar width locally and reserve chat space. Slide the right pane intact on open and close, reversible and inert on exit. Respect reduced motion. Returning to Projects restores the layout from the first frame without replaying slides or content fades.

## Editing

Use in-place dialogs even from archived Projects. Deduplicate submits, switch only on success, restore focus on cancel and keep failed input. Stack on narrow screens. Directory and Automation pickers start at the Environment root. Fill a name only if blank. Offer explicit [clone and link](project-sources.md) with parent, editable subfolder and destination preview, or save a link for later conversion. Show the checkout and offer its terminal. Manage documents in inventory and retry Apps through the shell.

Managers delegate directly or through specialists using their own [Worker settings](project-worker-routing.md). Separate chat and Worker models. Explain CLI accounts, tools, native permissions, network and access beyond the starting directory in settings, role selection, review, renewal and channel grants. Redeven never approves on the user's behalf.

Show a row per role in Settings with its chat model, agent and execution model. Edit in the role profile. Offer Redi, the supported CLIs and explicit removal. Clear incompatible model choices on agent change. New grants apply to new conversations. Load models on demand and allow retry and Claude aliases. Preserve saved choices on discovery failure. Present run limits separately.

In ordinary conversations, change the role model for the next message and the Worker model for new tasks from the composer. Retain drafts, history, focus, active work and global preferences. Compact layouts use the composer overflow. Show the pinned models in review and results. Settings makes no inference requests.

For infrastructure offer provider credentials, SSH import/manual entry, database URIs, SQLite picker and instructions alone. Suggest a first-line name; keep optional metadata collapsed. Keep expanded guides stable during catalog loads. Clear credentials on driver change, confirm SSH fingerprints before authentication, require [verification](project-sources.md#verified-connections), support reuse, recheck and confirmed removal.

Edit [roles, portraits and capabilities](project-role-profiles.md) in place.

# Boundaries

Navigation, previews, templates and editors neither grant authority nor launch work. Never show one role's transcript under another or substitute a missing workflow, checkout or account.

# Evidence

- `EnvProjectsPage.browser.test.tsx` covers drafts, concurrent runs, cancellation and focus.
- `ProjectPresentation.browser.test.tsx` covers independent role models, draft continuity, themes, responsive layout, reduced motion, history, live steps, scroll control and report fidelity.
- `checkProjectWorkspace.mjs` exercises the authenticated Runtime, first turn, panel continuity and parallel Worker review.
