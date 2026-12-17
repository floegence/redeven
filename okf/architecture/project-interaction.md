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

Select the first Project (active first, then latest update). Show setup only after confirming an empty index. Ignore stale responses and retain valid selections. Use the Activity flag and a searchable Floe switcher with archived choices. Distinguish selection from focus and hover. No library page.

Keep the Project switcher, creation and Roles/Features controls at the top of the sidebar. Pin repositories, terminal, settings and collapse below the scrolling list. Align the compact chat title with the switcher and show contextual details only when relevant. Keep the global shell and omit a separate Project toolbar.

Keep the first terminal group form visible during creation. Show the session panel only when the Project catalog contains a saved group.

Start with the manager's general chat or a fresh composer. Restore a matching role, item, draft or conversation on return. Separate the manager from specialists. Use full-row selection, create beside search and disclosure only for parents. Load work before prompts. A description cannot replace or submit input. Each of repository, material and services expands in place, one at a time. Show linked counts; services cover infrastructure, extensions, Apps and channels. Model setup never blocks organizing assets.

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

Use the same unframed transparent character throughout. Manager, neutral and seven specialist defaults are distinct. Resolve former flower keys without rewriting them. Empty means manager or neutral, not name inference. The gallery pairs 3D and pixel art for portrait-001…100, animal-01…20 and object-01…20. Prefix pixel- selects pixel art; pixel-default follows context. Preserve character across style changes and selection while browsing. Search localized names and specialties; shuffle within style and collection excluding the current character. Escape clears focused search then discards preview. Confirm into the draft, save to persist. Avatar-only edits advance Project revision, not role permissions or version. Pinned chats show the current avatar.

# Boundaries

Navigation, previews, templates and editors neither grant authority nor launch work. Never show one role's transcript under another or substitute a missing workflow, checkout or account.

# Evidence

- `EnvProjectsPage.browser.test.tsx`: sidebar resizing, shortcuts, selection, stale responses, focus, filters, drafts, templates and retries.
- `ProjectPresentation.browser.test.tsx`: real composer and transcript, compact and desktop layouts, light and dark themes.
- `checkProjectWorkspace.mjs`: authenticated Runtime, sidebar drag and reset, drawer focus, scoped terminal, settings deep links, two specialists and combined review.
