---
type: Interaction Contract
title: Project workspace interaction
tags: [projects, flower, ui]
lifecycle: contract
reviewed_at: "2026-12-19"
---
# Summary

Open the [manager](project-management.md) chat directly. Browse roles and work on the left and inspect resources on the right. Preserve drafts, focus and live sessions across layouts. [Project scope](project-workspaces.md) determines membership and authority. Review deliveries before applying patches. Distinguish the role’s chat model from its Worker and explain local CLI permissions.

# Contract

## Entry and layout

Open the most recently updated active Project. Keep archived Projects out of the switcher. Offer archive search, read-only inspection and explicit restoration at the selected revision. After archiving, select the next active Project or offer creation and archive access. Replace the archived composer with a read-only notice. Ignore stale responses and distinguish selection, focus and hover.

Align chat and sidebar headers. Keep creation and Roles/Features by the switcher. Pin repositories, materials, Automations, Apps, Terminal and Settings below Roles only. Align rows at minimum width.

While the selected row is visible, retain an accessible chat heading without repeating role, work, Worker or status. Restore context when scrolling, folding, filtering or drawer mode hides the row. Keep checkout, checks, alerts and actions available. Preserve drafts and expanded evidence.

Use full-row selection, creation beside search and disclosure only for parents. Load work before prompts.

In writable manager drafts without work, greet by Project name without persisting. Offer clarification or planning from the description. Fill and focus only blank drafts. Never auto-send, call a model or create a thread. Anchor the composer through first turn and review.

Expand one collection inline with counts, names and direct add dialogs. Its heading opens the panel and collapses choices. Escape restores focus. Keep repositories, materials and services (infrastructure, extensions, Apps, channels) available alongside Redi setup or diagnostics.

Align progress above the composer's left edge. Replace it with pending questions until execution resumes. Keep the [answer before the final reply](../ui/flower-timeline-ordering.md). Shell attention spans chats.

No repository selector or dispatch form. List roots before files in [references](../ui/flower-composer-references.md). One removable reference pins a validated root on submission. Never choose by order or retarget follow-ups. Items offer only their checkout. Show the actual directory. New chat restores the role or item draft, not history or checkout. History never sends. Reconcile by ID without stealing input or focus.

## Companion panels

Shortcuts open tabs directly. Automations and Apps keep actions in the tab. Other shortcuts offer a separate scrolling list above the buttons. Omit duplicate actions. Arrow Up enters the list. Repeat or Escape folds it, keeping the tab. Fold on tab change or permission loss. In drawers use full-width tabs with actions.

Separate Terminal from checkout launch. Show group creation until saved. Share panels with Features. Keep inactive tabs inert. Preserve chat, references, settings edits and shells. Clear tabs on Project change.

Align tabs with the chat header. Drag or use Alt+Shift+Left/Right to reorder open tabs without changing selection or moving live panels. Escape cancels a drag or hides the pane. Delete closes and focuses a neighbor in the new order, then source or chat. On narrow screens cover chat and offer Back.

## First delivery

Roles may answer, clarify or [propose a change](project-management.md#reviewed-development). Review goal, recipient, criteria, repository, commit, Worker and routing reason, data access and expiry above the composer. Show Redi and Worker models separately, including the CLI default when no Worker model is pinned. Blocked proposals allow repair or dismissal. Decline this proposal or approve one linked item; reconcile lost receipts with the same request and key. A completed turn proves neither dispatch nor acceptance.

Show the latest attempt's patch and independent check. Require separate target confirmation before applying. Never retry an unknown write. On confirmed interruption offer [handoff](project-worker-development.md#stopped-work-and-handoff) under Changes and tests. Guard unsaved text, distinguish returned edits from prior tests and confirm expired scope renewal separately. Neither handoff nor renewal starts work.

Open [channels](project-channels.md) with write and execute rights even without a model. Offer reusable accounts and manager drafts. Keep secrets in the form. Only prefill an idle, empty manager composer with a model. Retain drafts per request. Review incoming work under the pinned recipient. Preview recipient, audience, model and passages for answers; default to review. Separately preview checkout, commit, model and CLI for development. Show expiry, usage, revocation, receipt and delivery separately. Check uncertain GitHub sends by link.

## Work and focus

List user conversations directly under roles by thread ID, not title. Remember each role's last user chat or draft independently of execution views. New conversation clears filters and opens a fresh draft even when folded. Keep continuations separate. Rename the thread; pin and archive locally without deleting history. Show active work despite archival. Refresh thread summaries when the current Redi turn settles, without a model call.

Exclude explicit delivery origins and assignment targets from chat navigation. Surface execution on the latest user thread or its source. Open details via related work or Features → Work, filterable by role and state, not progress text. Selecting a chat never opens Execution. Inspect attempts, PID, phase, output and receipts independently without sending. Distinguish queue, execution, receipt and verification. Stop only the chosen run. On refresh failure retain focus but suppress live indicators and stop. Only clear the exact opened update. Keep links to parents, children and prerequisites.

Search loaded roles, chats, work, Worker names/tasks and authored workflows. Temporarily expand matches. Filter live conversations by running Workers. Reset on Project change. Show non-archived workflows under authenticated authors with revision publication, not trigger state. Open only that workflow, retaining scope through history, previews and downloads.

Dock navigation without a toggle above 720px. Otherwise overlay a drawer. Escape clears filters then closes and restores focus. Preserve drafts and focus content without opening the keyboard. Drag either divider or use arrows, Home and End. Double-click or Enter resets. Save sidebar width locally and reserve chat space. Slide the right pane intact on open and close, reversible and inert on exit. Respect reduced motion. Returning to Projects restores the layout from the first frame without replaying slides or content fades.

## Editing

Use in-place dialogs even from archived Projects. Deduplicate submits, switch only on success, restore focus on cancel and keep failed input. Stack on narrow screens. Directory and Automation pickers start at the Environment root. Fill a name only if blank. Offer explicit [clone and link](project-sources.md) with parent, editable subfolder and destination preview, or save a link for later conversion. Show the checkout and offer its terminal. Manage documents in inventory and retry Apps through the shell.

Task Worker delegation pairs each role with its [task Worker Agent](project-worker-development.md). The manager can delegate directly or assign a specialist who delegates under their own settings. Chat models stay independent. In settings, role selection, delivery review, renewal and channel authorization, explain that the CLI uses its local account, tools and permissions. It may access files outside the starting directory or use the network. Redeven never supplies approval on the user’s behalf. Show Project defaults, role inheritance and limits separately. Name the fewest-running-tasks policy and show its Environment-wide scope and tie order. Explain when a preference breaks ties. List every supported task Worker Agent, including those without a grant. Show installation and role access independently. Expand a Worker to manage enabled roles directly through the versioned role editor operation. Save each grant or revocation immediately and preserve other capabilities and draft routing changes. Allow removal even when a CLI is missing. New grants apply to new conversations. Load searchable [Worker models](project-worker-routing.md) on demand for installed Workers with an enabled role grant. Support retry and restoring the Agent default. Claude Code accepts aliases in search. List built-in Redi first with a single role grant and the option to follow the delegating role’s model. Show the selected model and tool steps on the work item. Use the Environment shell configuration for external Workers. Show actionable discovery errors and keep saved choices while installation checks finish. List each candidate once and reveal preferred or fixed use after selection. Allow a short routing description at either level. Show enabled candidates and length. Explain that the delegating role chooses an authorized Worker based on the task and description in its current turn. Keep separate drafts when switching modes, discard on cancel and never send a model request from Settings. A Project lock must show incompatible roles and warn before saving clears individual preferences. Restore those preferences when leaving exclusive mode before saving. Link missing role capabilities to the role editor.

For infrastructure offer provider credentials, SSH import/manual entry, database URIs, SQLite picker and instructions alone. Suggest a first-line name; keep optional metadata collapsed. Keep expanded guides stable during catalog loads. Clear credentials on driver change, confirm SSH fingerprints before authentication, require [verification](project-sources.md#verified-connections), support reuse, recheck and confirmed removal.

Select shared skills, MCP and Redi plugins per group. Open the exact [Settings tab](../ui/runtime-settings.md), reload on return and retain pending selections. Mark inherited choices read-only in role profiles. Preserve omitted groups and offer explicit removal of unavailable pins. Apply shared choices next ordinary turn, not to restricted deliveries.

Start blank or retain separate localized drafts per specialist template. Check Redi Worker by default in each fresh draft and remember deselections independently. Save an independent role. Keep the localized manager's lead mark after renaming. Its profile is editable, not removable or disableable. Disabled specialists retain history and profile editing, not new chats or turns.

Keep portraits transparent and unframed. An empty avatar shows Redi in a jacket and tie for managers, neutral otherwise, regardless of name. Use the shared articulated portrait. Greet on arrival or focus, listen to drafts and follow the active manager conversation's confirmed Redi scene. Celebrate a witnessed completion once, not on opening history. Only the avatar picker rehearses work gestures. Idle glances and adjusting the tie never indicate work. Pause during drag and resize; stay still for reduced motion or forced colors.

Explicit clay-default and pixel-default retain human portraits. Resolve old flower keys without rewriting. Pair 3D and pixel styles (pixel- prefix) for seven specialists, portrait-001…100, animal-01…20 and object-01…20. Keep identity on style changes. Search localized names and specialties; shuffle within style and collection excluding the current portrait. Escape clears search then discards preview. Confirm into draft, save to persist. Avatar edits alone advance Project revision, not permissions or role version. Pinned chats show current avatars.

# Boundaries

Navigation, previews, templates and editors neither grant authority nor launch work. Never show one role's transcript under another or substitute a missing workflow, checkout or account.

# Evidence

- `EnvProjectsPage.browser.test.tsx`: conversation identity, concurrent inspection, drafts, focus, persistent navigation, resize, panel motion and filters.
- `ProjectPresentation.browser.test.tsx`: delegation, routing descriptions, Project locks, manager greeting, drafts, reduced motion, compact and desktop layouts, column alignment at both resize limits and both themes.
- `checkProjectWorkspace.mjs`: authenticated Runtime, model setup, first turn and review alignment, sidebar resize, focus, shell identity across tabs, settings, two specialists and combined review.
