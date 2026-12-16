---
type: Interaction Contract
title: Automation canvas and run inspection
tags: [automation, ui, canvas]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Automation combines a Flower-first editor with read-only run canvases. Drafts, selection and focus survive navigation, polling and inline expansion. This contract owns library management, transcript continuity and delivery access; [workflow execution](automation-workflows.md) owns runtime authority and published Floe owns surface mechanics.

# Contract

## Library and authoring

Switch Workflows/Runs in the title row without remounting either view. Respect reduced motion. Distinguish publication from unfinished work; terminal results belong in history. Right-click, keyboard and overflow expose the same authorized commands, with separate deletion confirmation.

On a blank canvas, Flower sits above localized scenario starters. My draft restores independent free text, attachments and refs. Guided creation asks one question at a time; only bracketed cadence/path/mode parameters are editable. Preserve focus, five editor lines and one parameter row. Open picks from text, chip or Alt+Down; reject stale results. Snapshot selected files at publication. Dashed reference links are not dependencies; unlinking never deletes a source.

Save starters on save, edited return, publication or Send. Only Send submits. Retry frozen create identity/payload and rebase later edits on receipt. Never edit JSON order or retired format-2 paths. Authenticate reads; fence disconnects without replay. Distinguish loading, empty and failure. A saved workflow alone can open its owner-scoped Extensions dialog; retain filters, tabs and actions above one scrolling list. Escape leaves nested editors before settings.

Floe owns ports, hit targets, exclusive selection, context menus and undoable edges. Null/omitted dependencies draw none. Paste/drop text or URL references. Expanded loops and parallel blocks retain scoped IDs, positions and viewport; collapsed children are inert. Persist owner/Environment/workflow layout and bounded undo separately from the definition. Honor reduced motion.

Keep node inspection separate from transient settings: goal/model/inputs first, fixed Ask/removal actions, no editable internal run paths. Offer only eligible same-scope predecessors. Publication owns export and exact MCP tool authorization; triggers own cadence, timezone, capacity, overlap and termination. Flower chooses available tools, not the inspector. Preserve fixed bindings/args until explicit conversion. Result forms support automatic/text/list/record without rewriting custom constraints. Run forms inherit schema/trigger defaults, omit cleared optionals and keep invalid JSON through dismissal. Equal reads never replace drafts or focus.

Store raw run drafts separately from frozen requests by owner, workflow, publication and entry. A definitive rejection allows corrected input under a new ID. Resolve lost responses by original ID. A negative lookup requires atomic closure against a late submission.

## Published versions

Review active plans before publishing. Default to pause, allow explicit retention on the pinned version, and keep old bindings accessible. A new publication requires separate enablement.

Show pending saved edits since publication with Undo; hiding review never deletes the record. Page immutable versions newest first (30); inspect complete snapshots read-only, including nested nodes and captured refs. Compare draft or two bounded complete versions server-side. Fence obsolete selections.

Restore edits only the draft with current write authority, revision and guarded undo. Resolve/save local conflicts first; save itself cannot restore. Legacy/plugin versions are inspectable only. Preserve concurrent edits and exact retry identity. Refresh only clean baseline caches. Execution requires explicit publication; restoration changes no prior publication, grant, plan or run.

## Flower ownership

Prepare the designer at its launcher; leaving or losing access cancels preparation. Preserve canvas, viewport and controls. First Send moves the same composer to its owner-bound thread with canonical attachments. Accepted run entry closes the designer but keeps thread/draft; cancellation or rejection leaves it open. Localize readiness suspension to the embedded reader.

The [header island](../ui/flower-activity-companion.md#contextual-ask-flower) dispatches Ask to the designer. Freeze workflow, revision, scope and edge endpoints when the menu opens. Focus a removable reference; only Send saves/submits. At-caret `@` offers files/directories without searching or stealing focus. Cancel keeps literal text; a current confirmed pick replaces only that trigger with a staged reference, not workflow input or a grant.

## Runs and delivery

[Run inspection](automation-run-inspection.md) owns execution history, transcript continuity, context and delivered files.

## Authorization and stability

Use global Floe dialogs with fixed actions. Nested Escape/backdrop dismiss without effects and restore focus/values. Fence late cadence previews. Searchable review grants only exact capabilities. The primary action resolves conflicts, publishes changes or runs an explicit clean version. Route unpublished actions to review; existing triggers can pause. Publishing neither runs nor enables triggers. Link issues to exact nodes/settings and dismiss the modal before navigating. Renew only confirmed pre-admission authorization failure, without replay; reconcile uncertainty by exact identity.

# Boundaries

[Definition editing](automation-definition-editing.md) owns disjoint merge and guarded undo. Conflict review preserves base, draft and geometry, shows nested field/bulk choices and expandable exact values, and focuses the next unresolved choice. Review writes nothing. Recompare edits and save/publish only against the resolved revision. Show receipts without remounting Flower; local state confers no authority.

# Evidence

`internal/envapp/ui_src/src/ui/automation/` browser tests cover drag, menus, run/files, themes, native wheel input and Flower ownership. `EnvAutomationPage.readiness.browser.test.tsx` and `EnvAppShell.flowerCompanion.browser.test.tsx` cover readiness and companion ownership.
