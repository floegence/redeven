---
type: Interaction Contract
title: Project workspace interaction
tags: [projects, flower, ui]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Open the Project directly. The navigator groups work and running Workers by role. The main pane stays interactive in Flower. [Project scope](project-workspaces.md) owns membership and authority.

# Contract

## Entry and layout

Select the first Project in the Environment index (active first, then most recently updated). Only a confirmed empty index offers first-project setup. Refresh keeps a listed selection and ignores stale responses. The [manager](project-management.md) is first, separated from the other team members. With no saved selection, open the manager's general conversation or a fresh composer, not a work item. Restore the chosen role, conversation, item or draft on return. A mismatched conversation cannot be shown under another role. Navigation never starts an execution.

Start in the manager composer. Optional descriptions never replace input or submit. Load work before offering prompts. Create roles near search. Select the whole role row; expand only roles with children. Count running Workers. Show model or command round, independent check and whole elapsed minutes when known. Failed refresh preserves selection but hides live indicators and disables stop.

The first request offers three optional disclosures: link a repository, add material, or connect services. Expand one at a time. Services includes infrastructure, extensions, Apps and available message channels. Inventory headings show linked counts. Opening an editor or correcting a rejected submission preserves the draft. Model setup does not block organizing a Project.

No repository selector. The [reference menu](../ui/flower-composer-references.md) lists local roots before files. Only one matching removable reference at first submission pins a validated repository; never guess by order. Follow-ups cannot retarget the thread. Items suggest only their bound root. Show the actual directory in the header. Remote links are not working directories.

New conversation restores the role or work draft, not an old thread ID, repository or transcript. History never sends. Late receipts update only the matching conversation without displacing the draft.

Infrastructure offers cloud providers, SSH aliases or manual entry, database URIs, a SQLite file picker and custom records. Clear secrets on driver change and show SSH fingerprints before authentication. Require a [successful check](project-sources.md#verified-connections) for verified entries. Allow recheck, confirmed removal and reuse without reentering credentials.

For a custom resource the instructions alone suffice. Suggest an editable name from the first line and collapse optional metadata. The inventory expands the guide without claiming connectivity. Service catalog loading must not move the guide or reset its disclosure.

Select shared skills, MCP connections or Flower plugins per group from either entry point. Managing missing components opens the corresponding [Settings tab](../ui/runtime-settings.md). Return to the pending selection and reload the catalog. Keep unavailable pins visible for explicit removal. The role editor marks inherited selections as read-only and writes only role-specific choices. Shared selections apply at the next ordinary role turn. Reviewed delivery permissions remain unchanged.

With execution access the remote editor defaults to [clone and link](project-sources.md). Pick the parent, edit the suggested subfolder and review the destination. Saving only a link remains explicit; it can later be converted in place. Success shows the registered path and offers a terminal without changing the role's draft. Opening a terminal from a repository row also targets that exact checkout. Never start a shell automatically after cloning.

The embedded conversation owns pointer input in its pane. Reconcile manager-created roles and work by ID, without closing an editor or moving focus. A specialist turn finishing means review is possible, not that a Worker ran or that the item was accepted.

The Activity entry and searchable Project switcher share a milestone flag, distinct from Files and Apps. The toolbar aligns the switcher with the navigator and keeps creation and view controls available without a library page. Archived Projects remain selectable. Project choices use Floe listboxes; the check indicates the committed value, separate from hover and keyboard highlight.

## First delivery

The role can answer, clarify or [propose development](project-management.md#reviewed-development). Show goal, owner, criteria, checkout, commit, Worker, routing reason, data boundary and duration above the composer. Separate Flower's model from unverified CLI identity. Blocked proposals allow recovery or dismissal only. Decline the displayed proposal or authorize one item without moving focus. Link it in the source chat. Match the latest attempt before showing or downloading its patch and independent test. Applying a verified patch requires separate destination confirmation. An unknown write is never replayed.

Review incoming briefs under the pinned recipient, then confirm one checkout, commit and Worker. Reconcile lost receipts with the frozen request and key.

After a confirmed interruption, offer [handoff](project-worker-development.md#stopped-work-and-handoff) in Changes and tests. Guard unsaved text on dismissal. Show returned changes separately from prior tests. Confirm expired scope renewal separately; neither action dispatches work.

Open [Message channels](project-channels.md) with write and execute rights even without a model. Offer GitHub, Feishu, reusable accounts and manager drafts. Keep secrets in the authorization form. Assistance fills only an empty idle manager composer with a model. Preserve drafts per request. Preview role, source, model and passages before document answers. Default to review. Preview repository, commit, model and Worker separately for unattended development. Show expiry, usage and revocation. Distinguish setup, receipt and delivery. Verify uncertain GitHub replies by link, not by resending.

## Work and focus

Group by role. Separate queue, execution, receipt and verification. Select only the destination. Link parent and children with verified counts; open the exact item's latest chat or Worker source. Expand reports, criteria, prerequisites and evidence in place. Opening clears only the matching result marker, never a newer update or role receipt.

Search matches loaded roles, work, role-authored automation titles, conversations and Worker identities or tasks. The live filter narrows results to work with running Workers. Filtering temporarily reveals matches without changing the open thread, draft or ordinary disclosure preferences. Switching Projects clears filters and focus mode. Polls reconcile by durable ID without replacing focused rows or replaying entrance animations.

Only non-archived workflows with an authenticated role origin appear beneath the author. Their status describes publication of the current revision, not whether a trigger is enabled. Selecting a row opens that exact workflow in Project Automation. A missing target never selects a substitute. Returning to Roles retains the conversation and unsent input. History, version comparisons, output previews and deferred downloads use the same Project as the original request.

On wide panes, hiding the navigator gives Flower the full width. The feature overview presents asset destinations and active work once; only detail pages need a feature navigator. Opening a feature must not discard the conversation or draft. Compact panes use a bounded, independently scrolling disclosure. Escape clears a filter first, then closes the disclosure and restores trigger focus. Selection moves focus into content without invoking the software keyboard. Respect reduced motion.

## Editing

The built-in role has a localized default name and team-lead mark. The user may change its name, avatar, SOUL.md and selected capabilities, but cannot disable or delete it. A renamed manager retains its designation. Disabled specialists remain visible with readable history and an editable profile but cannot start conversations or submit turns. A role edit preserves omitted capability groups; unavailable Worker selections can be removed without clearing unrelated selections.

The navigator, conversation, work overview and editor share a transparent cartoon avatar without a frame or backdrop. The manager, neutral profile and seven specialist templates have distinct characters. Interpret the seven former flower keys as the corresponding specialists without rewriting stored profiles. An empty avatar selects the manager or neutral profile, never a role inferred from a name. The local gallery also offers 100 professional characters (`portrait-001` through `portrait-100`), 20 animals (`animal-01` through `animal-20`) and 20 animated objects (`object-01` through `object-20`). Each character has matching 3D and pixel artwork. The `pixel-` prefix selects pixel art; `pixel-default` selects the pixel version of the contextual default.

Changing style preserves the character. Browsing collections does not change the selection. Search matches localized names and specialties in the active collection. Shuffle stays in that collection and style, excluding the current character. Escape clears a focused search first, then discards the preview. Confirmation updates the draft; saving the role persists it. An avatar-only change advances the Project revision, not the role version or its permissions. Pinned conversations read the current team avatar.

Add role starts blank. Offer localized templates beside the profile or in a compact Floe selector. Each preserves its name, avatar, SOUL.md and capability draft. Saving creates an ordinary specialist, independent of template and locale changes. Templates grant nothing. Edit existing roles directly.

Create from any Project, including archived ones, in an Environment dialog. Switch only on success; restore focus on cancel, retain failed input and deduplicate submissions. Editors keep the workspace mounted and stack on narrow screens. Never dispatch from an editor or discard unavailable options. Read, revise, download or remove documents in the inventory. Settings owns Worker routing and limits.

Directory and Automation pickers default to the Environment filesystem root. Directory confirmation fills the path and suggests a name only if blank. Retry failed Apps inventory in place via the shell.

# Evidence

- `pnpm run test:project-workspace` in the Env App package exercises a password-protected Runtime with built assets, Settings round trips, a real shared skill, guide-only creation and reuse, SQLite verification and removal, the first PTY and isolation from other Project and Environment catalogs. A loopback model fixture observes the selected directory on the first turn and its absence on a separate conversation. The test reopens both histories and checks that navigation sends no turns.

- `EnvProjectsPage.browser.test.tsx` covers entry, stale responses, disclosure, filtering, focus return, scoped drafts, template switching, save retries and asset actions. It opens the real Automation canvas for same-title workflows under different roles and checks a missing target separately.
- `ProjectPresentation.browser.test.tsx` renders the production Flower transcript and composer with fixture data in desktop and compact panes, in light and dark themes and with localized controls. A fixture Worker is not evidence of live CLI execution.
