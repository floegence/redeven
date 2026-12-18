---
type: Interaction Contract
title: Project workspace interaction
tags: [projects, flower, ui]
lifecycle: contract
reviewed_at: "2026-12-18"
---
# Summary

Projects opens directly in the [manager](project-management.md) conversation. Keep roles, work and Workers in the navigator and Redi interactive in the main pane. Features organize assets and settings without replacing a user's conversation. [Project scope](project-workspaces.md) determines membership and authority.

# Contract

## Entry and layout

Open the most recently updated active Project. Keep archived Projects out of the searchable switcher. The archive button opens a separate searchable list for read-only inspection and explicit restoration at the selected Project's revision. Archiving moves to the next active Project. With none left, offer creation and the archive from the empty state. Replace the archived composer with a read-only indication. Ignore stale responses and distinguish selection, focus and hover.

Align the chat header with the sidebar switcher. Place creation and Roles/Features there, not in a Project toolbar. Pin repositories, materials, terminal, settings and collapse below the list. Align icons, labels, trailing actions and status columns even at minimum width.

When the selected row is visible in the docked sidebar, let it identify the conversation. Keep an accessible heading, but do not repeat the visible role, work, Worker or status. Keep the checkout, checks, alerts and actions available. Restore context when the selection scrolls away, is folded or filtered out, or the sidebar closes or becomes a drawer. Preserve the conversation, draft and expanded evidence.

Restore the matching role, item, draft or chat on return. Separate manager and specialists. Use full-row selection, creation beside search and disclosure only for parents. Load work before prompts.

In writable manager drafts without work, greet by Project name without persisting. Offer clarification or planning from the description. Fill and focus only blank drafts. Never auto-send, call a model or create a thread. Anchor the composer through first turn and review.

Expand one collection inline with counts, names and direct add dialogs. Its heading opens the panel and collapses choices. Escape restores focus. Keep repositories, materials and services (infrastructure, extensions, Apps, channels) available alongside Redi setup or diagnostics.

Align progress above the composer's left edge. Replace it with pending questions until execution resumes. Keep the [answer before the final reply](../ui/flower-timeline-ordering.md). Shell attention spans chats.

No repository selector or dispatch form. List roots before files in [references](../ui/flower-composer-references.md). One removable reference pins a validated root on submission. Never choose by order or retarget follow-ups. Items offer only their checkout. Show the actual directory. New chat restores the role or item draft, not history or checkout. History never sends. Reconcile by ID without stealing input or focus.

## Companion panels

Each shortcut activates its companion tab immediately. In the docked sidebar, expand available actions above the fixed buttons, keeping the role list and longer action lists independently scrollable. Avoid duplicate add and edit actions in the tab. Repeat the shortcut or press Escape within its controls to fold the actions while keeping the tab. Arrow Up from the trigger enters the list. Clear the expansion on a tab change, hidden sidebar or loss of permission. In the compact drawer, go straight to the full-width tab with its actions.

Separate Terminal from launching in a named checkout. Show group creation until saved. Share panels with Features. Inactive tabs are inert. Preserve chat, references, settings edits and live shells. Clear tabs on Project change.

Align tabs with the chat header. Drag or use Alt+Shift+Left/Right to reorder open tabs without changing selection or moving live panels. Escape cancels a drag or hides the pane. Delete closes and focuses a neighbor in the new order, then source or chat. On narrow screens cover chat and offer Back.

## First delivery

Roles may answer, clarify or [propose a change](project-management.md#reviewed-development). Review goal, recipient, criteria, repository, commit, Worker and routing reason, data access and expiry above the composer. Show Redi and Worker models separately, including the CLI default when no Worker model is pinned. Blocked proposals allow repair or dismissal. Decline this proposal or approve one linked item; reconcile lost receipts with the same request and key. A completed turn proves neither dispatch nor acceptance.

Show the latest attempt's patch and independent check. Require separate target confirmation before applying. Never retry an unknown write. On confirmed interruption offer [handoff](project-worker-development.md#stopped-work-and-handoff) under Changes and tests. Guard unsaved text, distinguish returned edits from prior tests and confirm expired scope renewal separately. Neither handoff nor renewal starts work.

Open [channels](project-channels.md) with write and execute rights even without a model. Offer reusable accounts and manager drafts. Keep secrets in the form. Only prefill an idle, empty manager composer with a model. Retain drafts per request. Review incoming work under the pinned recipient. Preview recipient, audience, model and passages for answers; default to review. Separately preview checkout, commit, model and CLI for development. Show expiry, usage, revocation, receipt and delivery separately. Check uncertain GitHub sends by link.

## Work and focus

Keep New conversation beside every writable enabled role, even when folded. Clear filters and open its draft, not a work continuation. Indent one selectable row per item under its role. Fold the live Worker icon, stage, elapsed minutes and separate stop control into that row. Open the latest conversation; keep earlier threads in history. For items with attempts, show Execution alongside wide chats or on demand in compact layouts. Inspect attempts, PID, plain output and receipts without sending or changing the draft. Distinguish queue, execution, receipt and verification. Refresh failures preserve selection but hide live indicators and disable stop. Reconcile by ID without remounting focused rows or replaying entrances. Link parents, children and counts to exact chats and Worker sources. Expand criteria, dependencies, reports and evidence in place. Clear only the opened marker, never newer results or role receipts.

Search loaded roles, work, conversations, role-authored workflows and Worker names/tasks. Live filtering requires running Workers. Temporarily expand matches without changing drafts, selection or disclosure preferences. Project switching resets filters. Show only non-archived workflows with authenticated origin under their author. Indicate current revision publication, not trigger state. Open that workflow only. Preserve Project scope across history, version comparisons, previews and deferred downloads.

Drag either divider or use arrows, Home and End. Double-click or Enter resets sizing. Remember sidebar width locally, preserving room for chat. Allow collapse and reopening. Up to 720px use a sidebar drawer without shifting chat. Escape clears filters then closes and restores focus. Focus selected content without opening the keyboard. Preserve drafts and respect reduced motion.

## Editing

Use in-place dialogs even from archived Projects. Deduplicate submits, switch only on success, restore focus on cancel and keep failed input. Stack on narrow screens. Directory and Automation pickers start at the Environment root. Fill a name only if blank. Offer explicit [clone and link](project-sources.md) with parent, editable subfolder and destination preview, or save a link for later conversion. Show the checkout and offer its terminal. Manage documents in inventory and retry Apps through the shell.

Task Worker delegation pairs each role with its [task Worker Agent](project-worker-development.md). The manager can delegate directly or assign a specialist who delegates under their own settings. Chat models stay independent. Show Project defaults, role inheritance and limits separately. Name the fewest-running-tasks policy and show its Environment-wide scope and tie order. Explain when a preference breaks ties. Offer [Worker models](project-worker-routing.md) per Project with a searchable list on demand, retry and an explicit Agent default. List each candidate once and reveal preferred or fixed use after selection. Allow a short routing description at either level. Show enabled candidates and length. Explain that the delegating role chooses an authorized Worker based on the task and description in its current turn. Keep separate drafts when switching modes, discard on cancel and never send a model request from Settings. A Project lock must show incompatible roles and warn before saving clears individual preferences. Restore those preferences when leaving exclusive mode before saving. Link missing role capabilities to the role editor.

For infrastructure offer provider credentials, SSH import/manual entry, database URIs, SQLite picker and instructions alone. Suggest a first-line name; keep optional metadata collapsed. Keep expanded guides stable during catalog loads. Clear credentials on driver change, confirm SSH fingerprints before authentication, require [verification](project-sources.md#verified-connections), support reuse, recheck and confirmed removal.

Select shared skills, MCP and Redi plugins per group. Open the exact [Settings tab](../ui/runtime-settings.md), reload on return and retain pending selections. Mark inherited choices read-only in role profiles. Preserve omitted groups and offer explicit removal of unavailable pins. Apply shared choices next ordinary turn, not to restricted deliveries.

Start blank or retain separate localized drafts per specialist template. Save an independent role. Keep the localized manager's lead mark after renaming. Its profile is editable, not removable or disableable. Disabled specialists retain history and profile editing, not new chats or turns.

Keep portraits transparent and unframed. An empty avatar shows Redi in a jacket and tie for managers, neutral otherwise, regardless of name. Use the shared articulated portrait. Greet on arrival or focus, listen to drafts and follow the active manager conversation's confirmed Redi scene. Celebrate a witnessed completion once, not on opening history. Only the avatar picker rehearses work gestures. Idle glances and adjusting the tie never indicate work. Pause during drag and resize; stay still for reduced motion or forced colors.

Explicit clay-default and pixel-default retain human portraits. Resolve old flower keys without rewriting. Pair 3D and pixel styles (pixel- prefix) for seven specialists, portrait-001…100, animal-01…20 and object-01…20. Keep identity on style changes. Search localized names and specialties; shuffle within style and collection excluding the current portrait. Escape clears search then discards preview. Confirm into draft, save to persist. Avatar edits alone advance Project revision, not permissions or role version. Pinned chats show current avatars.

# Boundaries

Navigation, previews, templates and editors neither grant authority nor launch work. Never show one role's transcript under another or substitute a missing workflow, checkout or account.

# Evidence

- `EnvProjectsPage.browser.test.tsx`: sidebar and panel resizing, shortcuts, tab lifecycle, selection, stale responses, focus, filters, drafts, templates and retries.
- `ProjectPresentation.browser.test.tsx`: delegation, routing descriptions, Project locks, manager greeting, drafts, reduced motion, compact and desktop layouts, column alignment at both resize limits and both themes.
- `checkProjectWorkspace.mjs`: authenticated Runtime, model setup, first turn and review alignment, sidebar resize, focus, shell identity across tabs, settings, two specialists and combined review.
