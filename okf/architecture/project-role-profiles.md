---
type: Interaction Contract
title: Project role profiles and conversation openings
tags: [projects, roles, ui]
lifecycle: contract
reviewed_at: "2026-12-22"
---
# Summary

Projects owns the identity and opening of each role conversation. Managers and specialists can greet users and link to relevant work before the first message. Role chats share Redi history, input, setup actions and recovery while keeping their own opening in place of the general assistant home.

# Contract

## First contact

Use a local opening for drafts and loaded empty conversations. Never write it into history, create a thread, call a model or start a Worker on arrival. Align the portrait, name and short greeting with the reading column. Do not repeat a visible chat header. Read-only chats show their restriction instead of inviting requests. Keep provider setup inline, without directory controls or generic suggestions. A loading or failed read never counts as an empty conversation. Restricted execution does not offer a fresh role chat.

The primary manager can surface work across the Project; specialists see only their own. Offer at most two unfinished items, prioritizing decisions and review over activity. Independent discussions start clean. Explicit continuation references only the requested item. Open details without changing the draft, assigning the work or adopting a checkout. A work link is not a turn-specific Worker handoff.

## Profile editing

Use an editable localized opening per template. Treat it as plain display text, never instructions. A blank opening uses the localized manager or specialist default. Do not infer duties from names or avatars, or display SOUL as a greeting.

Select shared skills, MCP and Redi plugins per group. Open the exact [Settings tab](../ui/runtime-settings.md), reload on return and retain pending selections. Mark inherited choices read-only in role profiles. Preserve omitted groups and offer explicit removal of unavailable pins. Apply shared choices next ordinary turn, not to restricted deliveries.

Start blank or retain separate localized drafts per specialist template. Reserve the capability column while catalogs load so the submit button stays in place. Stack fields on narrow screens. Start each fresh draft with Redi Worker. Retain independent [chat, agent and execution choices](project-worker-routing.md) per draft. Save an independent role. Keep the localized manager's lead mark after renaming. Its profile is editable, not removable or disableable. Disabled specialists retain history and profile editing, not new chats or turns.

Group portrait, name and opening next to the SOUL editor. Expand the same text field for writing. Escape restores the layout and focus before closing the dialog. Keep each model choice on its own row and its dropdown within the visible area. Prefer directory names, preserve full IDs for search, inspection and save. Long choices and extension names must fit without horizontal scrolling. Respect reduced motion.

Summarize skills, MCP connections and Redi plugins with their purpose and effective selection counts. Read only the category opened in the role editor. Search the loaded catalog by name, description or tool, filter to selections and render up to ten results per page. Reuse localized built-in descriptions and public tool metadata. Do not expose connection configuration. Retain selections across searches and pages. Limit direct assignments to 32 per group. Failed reads leave existing references intact. Confirm updates the role draft, cancel discards picker changes and Save persists the profile.

Keep portraits transparent and unframed. An empty avatar shows Redi in a jacket and tie for managers, neutral otherwise, regardless of name. Use the shared articulated portrait. Greet on arrival or focus, listen to drafts and follow the active manager conversation's confirmed Redi scene. Celebrate a witnessed completion once, not on opening history. Only the avatar picker rehearses work gestures. Idle glances and adjusting the tie never indicate work. Pause during drag and resize; stay still for reduced motion or forced colors.

Keep historical flower keys, clay-default and pixel-default. Pair 3D and pixel styles for specialists, portraits, animals and objects. Preserve identity on style change. Search localized names and specialties; shuffle within style and collection, excluding the current portrait. Escape clears search then preview. Save to persist. Avatar changes update pinned chats and Project revision, not role version or grants.

# Boundaries

[Workspace navigation](project-interaction.md) owns selection and panel layout. A role opening is local display text. It grants no permissions and sends no message.

# Evidence

- `EnvProjectsPage.browser.test.tsx` checks profile drafts, on-demand catalogs, search, pagination, grant limits, inheritance and layout.
- `ProjectPresentation.browser.test.tsx` checks long model identifiers, focus, capability drafts, role changes, work links, empty history and setup.
- `checkProjectWorkspace.mjs` exercises saved openings and role delegation with the Runtime.
