---
type: Interaction Contract
title: Automation canvas and run inspection
tags: [automation, ui, canvas]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Automation combines a Flower-first editor with read-only run canvases. Drafts, selection and focus survive navigation, polling and inline expansion. This contract owns library management, transcript continuity and delivery access; [workflow execution](automation-workflows.md) owns runtime authority and published Floe owns surface mechanics.

# Contract

## Library and authoring

Use shared headers, scrolling starters, filters and bounded cards. Publication (draft/published/changed) and execution stay distinct: workflow cards show only unfinished execution, never the latest terminal result. Owner-scoped activity prefers/counts unfinished runs and retains focus/menus. Right-click, keyboard and overflow menus share authorized edit, run, Flower, settings, history and confirmed deletion.

Starters persist on save, edited return, publication or Send; unsent edits survive reopening. Creation freezes retry identity/payload without losing in-flight edits. Authenticated readiness gates reads; disconnect cancels/fences observations without unmounting or replaying mutations. Distinguish loading, empty and failure.

Floe InfiniteCanvas, FloatingWindow and SurfaceFloatingLayer own mechanics. No card grips/glows. Ports support click/drag, snapping/cancel; wide-hit curves support exclusive selection, pointer/keyboard menus and undoable Delete/Backspace. References accept text/URL paste/drop. Parallel/loop blocks expand inline, retaining scoped IDs/viewport; frames, neighbors and curves animate unless reduced motion applies. Manual placement translates structural layout: overlap cannot feed back into dragging. Collapsed children are inert; local positions restore on collapse. Owner/environment/workflow UI storage and bounded undo survive tabs without rewriting definitions. Null/omitted dependencies mean no edges, including nested/local drafts.

Node/workflow settings remain separate. Inline titles, type selectors and dependency chips precede one scrolling instruction/reference body and fixed Ask Flower/removal footer. Workflow settings prioritize goal/model/directory; triggers own cadence/timezone, capacity, overlap and termination. Run forms use schema/trigger defaults and omit cleared optional values. Equivalent refreshes retain field identity, drafts, focus/selection and invalid JSON. Typed fields synchronize JSON without changing its type; removal clears obsolete validation only. Invalid JSON survives navigation/closure; schemas/limits expand on demand.

## Published versions

The independent toolbar history control and library menu open a floating version history, without leaving the editor. Versions are immutable publications, not every draft keystroke or save. Metadata pages contain 30 items in descending version order; selecting a version loads its complete snapshot. Read-only canvases support nested expansion, node instructions/references and full definition disclosure. A separate comparison view uses the server diff against the current draft. Loading, empty and error states remain distinct; late requests cannot replace a newer selection.

Restore requires a saved draft, current write permission and explicit action. It records an undoable revision-bound draft edit, never modifies publications, grants, plans or existing runs, and requires publication before execution. Concurrent or local edits are retained; uncertain restoration retries reuse the persisted request identity. Legacy and plugin-owned versions remain inspectable but cannot replace the generic editor's draft. Successful restore synchronization and publication update the baseline atomically and clear only clean local draft caches, so reopening cannot resurrect a replaced draft or manufacture a conflict. Comparisons accept two complete bounded publication snapshots, including captured references. Version windows retain the editor canvas and canonical Flower owner; narrow screens use a horizontal version strip and the shared Floe surface behavior.

## Flower ownership

Blank flows show name/settings, centered Flower composer and secondary dock; steps enable execution controls. First Send persists once through owner-bound, idempotent designer-turn preparation with canonical attachments and moves the same composer into conversation. History restores transcripts; manual placement hides entry without losing drafts. Flower owns content/drafts; Floe owns presence/interruption/reduced motion. Embedded transparency includes context/readiness wrappers. The canonical transcript scrolls above the composer through growth/resizing; exit retains content. Entry follows the canvas tab; the global companion yields as on Tessiven without unmounting ordinary drafts.

Ask freezes workflow/revision, nested scope and node/edge endpoints at menu opening; it focuses the retained designer composer with a removable reference. Only Send saves/submits through designer-turn preparation. Late actions cannot retarget editors.

## Runs and delivery

Library Workflows/Runs navigation separates definitions from execution history. Global Runs lists owner/environment-bound cursor pages of 50 across all workflows, including archived definitions; workflow history remains scoped. Both use newest-first immutable insertion order. Global search (execution title or ID) and status filtering happen before pagination; execution snapshot titles survive draft renames. Rows show workflow/time/status/version and retain full IDs in details. Searches, pages, scroll and focus survive opening/returning from another workflow; stale reads and canceled openings cannot navigate. Archived workflows retain inspection without an authoring link. Rows open identity/actions and Execution, Shared context and Files tabs. Full metadata uses a Floe popover with Escape/focus return. Open workflow restores drafts; Back restores list page/scroll/focus. Late responses cannot retarget instances or regress revisions.

One read-only execution canvas retains viewport/selection/attempts across polls. Progress excludes unknown/unstarted work. Blocks select actual items/iterations inline; changes close child inspection. Cards show explicit receipt/contribution summaries or instructions, status and elapsed time; initial framing preserves readability. One canonical read-only Flower owner survives node/attempt switches, refresh, resource tabs and closure. Readiness stays inside the inspector; wrappers fill its bounds and accept pointer input. Other controls expose runtime facts; retry history/errors/review remain inspectable.

The canvas shows six actual output previews, collapse and directory access. Reads fence stale responses, retain path owners and stop polling while hidden/disconnected/terminal. Intermediate files retain authenticated downloads/previews. File reads support 10,000 entries in render batches of 200; refresh retains directory/batch/owners/focus, navigation resets the batch. Legacy previews remain sandboxed; artifact selection survives polls, resets across runs. Empty delivery omits unavailable controls.

## Authorization and stability

Schedule/authorization/conflict windows retain exit/reopen state; footers stay fixed, closed layers inert. Use Floe pickers/checkboxes. Cadence edits invalidate late previews. Authorization summarizes exact canonical capabilities with expandable searchable tools, never widening authority. Publication creates a version but never starts a run or enables a trigger. The editor has one contextual primary action: review changes for conflicts, publish for an unpublished/changed draft, and run with an explicit version for a clean publication. Save appears only for pending edits or starter persistence; history remains independently accessible. Published workflows expose renewed publication through the actions menu. Library menus route unpublished drafts to publication. Read-only and disconnected states state their limitation. Drafts never execute; publication and execution remain separate explicit actions. Publication issues stay inside the floating review with links to the exact nested node or workflow settings, without adding a layout-shifting strip. Scheduling stays separate. Deletion uses global confirmation. Conflicts and accepted edits use server-derived recursive field differences, exact text excerpts and stable nested identities. Retained edit receipts expose inspection and guarded undo without remounting Flower. Localize surfaces, preserving technical field names.

# Boundaries

Conflicts retain the local base/draft and require saved-version review. The primary action opens the review window; conflict appearance never inserts a banner or shifts the canvas. The review explains preservation and required choices. Confirming the reviewed candidate saves it directly through the existing revision-bound edit path; using the saved version remains undoable. Editing during review requires a refreshed comparison before either choice can replace the draft. The comparison scroll region is keyboard accessible. The server composes disjoint fields only into a review candidate; overlapping fields require explicit choices. Review writes nothing, and a changed saved revision requires review again. Accepted undo uses guarded inverse operations rather than replacing a whole definition. Late loads/saves preserve edits. Pending actions retain controls/status without page loading; errors remain actionable. Local state grants no authority; reads never rewrite definitions/request identity.

# Evidence

`internal/envapp/ui_src/src/ui/automation/` browser tests cover drag, menus, run/files, themes, native wheel input and Flower ownership. `EnvAutomationPage.readiness.browser.test.tsx` and `EnvAppShell.flowerCompanion.browser.test.tsx` cover readiness and companion ownership.
