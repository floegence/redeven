---
type: Interaction Contract
title: Project workspace interaction
tags: [projects, flower, ui]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Projects opens directly in the [manager](project-management.md) conversation. Keep roles, work and Workers in the navigator and Flower interactive in the main pane. Features organize assets and settings without replacing a user's conversation. [Project scope](project-workspaces.md) determines membership and authority.

# Contract

## Entry and layout

Open the first Project (active, then latest update), not a library. Show setup only for a confirmed empty index. Ignore stale responses and retain valid selections. Use the Activity flag and searchable Floe switcher with archived choices. Distinguish selection, focus and hover.

Place the switcher, creation and Roles/Features atop the sidebar. Pin repositories, terminal, settings and collapse below the list. Align the compact chat title with the switcher. Show only relevant details. Keep the global shell without a Project toolbar.

Keep the initial terminal group form visible until the catalog has a saved group, then show sessions.

Start with manager chat; restore the matching role, item, draft or conversation on return. Separate manager and specialists. Use full-row selection, create beside search and disclosure only for parents. Load work before prompts.

In a writable manager draft without work, greet by Project name in the transcript, not as a saved message. Offer to clarify or plan from the description. Fill and focus only blank drafts. Neither entry nor suggestions send, call a model or create a thread. Anchor the composer through first turn and review.

Expand repositories, materials or services inline, one at a time. Escape closes and restores focus. Show counts; services include infrastructure, extensions, Apps and channels. Without a model, retain these actions alongside Flower setup or diagnostics.

Keep progress above the composer and aligned with its left edge throughout the transition from a question back to chat. A pending question replaces running feedback. Resume progress on confirmed execution and keep the [answer before the final reply](../ui/flower-timeline-ordering.md). The shell's attention count covers multiple conversations.

No repository selector or dispatch form. Offer local roots before files in the [reference menu](../ui/flower-composer-references.md). One removable reference on first submission pins a validated root. Never select by order or retarget a follow-up. Items offer only their bound checkout. Show the actual directory in the header. New conversation restores the role or item draft, not an old thread or checkout. History never sends. Reconcile late results by ID without stealing pointer input or focus.

## First delivery

Roles may answer, clarify or [propose a change](project-management.md#reviewed-development). Review goal, recipient, criteria, repository, commit, Worker and routing reason, data access and expiry above the composer. Distinguish Flower's model from the unverified CLI account. Blocked proposals allow repair or dismissal. Decline this proposal or approve one linked item; reconcile lost receipts with the same request and key. A completed turn proves neither dispatch nor acceptance.

Show the latest attempt's patch and independent check. Require separate target confirmation before applying. Never retry an unknown write. On confirmed interruption offer [handoff](project-worker-development.md#stopped-work-and-handoff) under Changes and tests. Guard unsaved text, distinguish returned edits from prior tests and confirm expired scope renewal separately. Neither handoff nor renewal starts work.

Open [channels](project-channels.md) with write and execute rights even without a model. Offer reusable accounts and manager drafts. Keep secrets in the form. Only prefill an idle, empty manager composer with a model. Retain drafts per request. Review incoming work under the pinned recipient. Preview recipient, audience, model and passages for answers; default to review. Separately preview checkout, commit, model and CLI for development. Show expiry, usage, revocation, receipt and delivery separately. Check uncertain GitHub sends by link.

## Work and focus

Group by role; count running Workers. Distinguish queue, execution, receipt and verification. Show model or command round, check and elapsed whole minutes when known. A failed refresh preserves selection but hides live indicators and disables stop. Reconcile by durable ID without remounting focused rows or replaying entrances. Link parent, children and verified counts to exact item chats and Worker sources. Expand criteria, dependencies, reports and evidence in place. Opening clears only that result marker, never a newer result or role receipt.

Search loaded roles, work, conversations, role-authored workflows and Worker names/tasks. Live filtering requires running Workers. Temporarily expand matches without changing drafts, selection or disclosure preferences. Project switching resets filters. Show only non-archived workflows with authenticated origin under their author. Indicate current revision publication, not trigger state. Open that workflow only. Preserve Project scope across history, version comparisons, previews and deferred downloads.

Drag the divider or use arrows, Home and End. Remember the preferred width locally and limit it to leave room for content. Double-click or Enter restores automatic sizing. Allow collapse and reopening. At pane widths up to 720px, use a drawer over the conversation without shifting it. Escape clears filtering, then closes and restores trigger focus. Focus content after selection without summoning the keyboard. Preserve unsent text across views. Respect reduced motion.

## Editing

Use in-place dialogs even from archived Projects. Deduplicate submits, switch only on success, restore focus on cancel and keep failed input. Stack on narrow screens. Directory and Automation pickers start at the Environment root. Fill a name only if blank. Offer explicit [clone and link](project-sources.md) with parent, editable subfolder and destination preview, or save a link for later conversion. Show the checkout and offer its terminal. Manage documents in inventory; retry Apps through the shell. Settings owns Worker routing and limits.

For infrastructure offer provider credentials, SSH import/manual entry, database URIs, SQLite picker and instructions alone. Suggest a first-line name; keep optional metadata collapsed. Keep expanded guides stable during catalog loads. Clear credentials on driver change, confirm SSH fingerprints before authentication, require [verification](project-sources.md#verified-connections), support reuse, recheck and confirmed removal.

Select shared skills, MCP and Flower plugins per group. Open the exact [Settings tab](../ui/runtime-settings.md), reload on return and retain pending selections. Mark inherited choices read-only in role profiles. Preserve omitted groups and offer explicit removal of unavailable pins. Apply shared choices next ordinary turn, not to restricted deliveries.

Start blank or retain separate localized drafts per specialist template. Save an independent role. Keep the localized manager's lead mark after renaming. Its profile is editable, not removable or disableable. Disabled specialists retain history and profile editing, not new chats or turns.

Keep portraits transparent and unframed. An empty avatar shows the pixel Redeven mascot for managers, neutral otherwise, regardless of name. Explicit clay-default and pixel-default retain human portraits. Resolve old flower keys without rewriting. Pair 3D and pixel styles (pixel- prefix) for seven specialists, portrait-001…100, animal-01…20 and object-01…20. Keep identity on style changes. Search localized names and specialties; shuffle within style and collection excluding the current portrait. Escape clears search then discards preview. Confirm into draft, save to persist. Avatar edits alone advance Project revision, not permissions or role version. Pinned chats show current avatars.

# Boundaries

Navigation, previews, templates and editors neither grant authority nor launch work. Never show one role's transcript under another or substitute a missing workflow, checkout or account.

# Evidence

- `EnvProjectsPage.browser.test.tsx`: sidebar resizing, shortcuts, selection, stale responses, focus, filters, drafts, templates and retries.
- `ProjectPresentation.browser.test.tsx`: manager greeting, draft preservation, reduced motion, compact and desktop layouts, light and dark themes.
- `checkProjectWorkspace.mjs`: authenticated Runtime, model setup, first turn and review alignment, sidebar resize, focus, terminal, settings, two specialists and combined review.
