---
type: Interaction Contract
title: Automation canvas and run inspection
tags: [automation, ui, canvas]
lifecycle: contract
reviewed_at: "2026-12-18"
---
# Summary

Automation pairs Redi-first editing with read-only run canvases. Preserve drafts, selection and focus across navigation, polling and expansion. [Workflow execution](automation-workflows.md) owns runtime authority and published Floe supplies surface mechanics.

# Contract

## Library and authoring

Adapt the library, canvas toolbar and run history to the available workspace width. Reuse an open Project tab across views. A role link must resolve its exact workflow against the current Project catalog, even when the tab already exists. Suspend background polling in hidden tabs.

Switch Workflows/Runs in title row without remount. Distinguish publication from unfinished work and keep results in history. Match authorized context, keyboard and overflow commands. Confirm deletion separately.

On blank canvas place Redi above localized starters. My draft restores text, attachments and refs separately. Ask one question at a time. Edit bracketed cadence/path/mode only. Keep focus, five lines and one parameter row. Open picker by text, chip or Alt+Down. Fence stale results. Snapshot files at publication. Dashed references add no dependency. Unlink preserves source.

Save starters on save, edited return, publish or Send. Only Send submits. Retry frozen create ID/payload, rebasing later edits on receipt. Preserve JSON order and exclude retired format-2 paths. Authenticate reads. Fence disconnects without replay. Distinguish loading, empty and failure. Restrict owner Extensions to saved workflows. Fix filters, tabs and actions above one scrolling list. Escape exits nested editors first.

Floe owns ports, hit targets, exclusive selection, menus and undoable edges. Null/missing dependencies draw none. Accept text/URL paste/drop. Preserve scoped IDs, positions and viewport for expanded loops/parallel blocks. Disable collapsed children. Store layout and bounded undo by owner/Environment/workflow outside definitions. Respect reduced motion.

Inspect nodes apart from transient settings. Lead with goal/model/inputs. Fix Ask/removal actions and protect internal paths. Offer same-scope eligible predecessors. Publish export and exact MCP grants. Triggers own cadence, zone, capacity, overlap and termination. Redi chooses tools. Keep fixed bindings/args until explicit conversion. Support automatic/text/list/record results without rewriting constraints. Run forms inherit schema/trigger defaults, omit cleared optionals and preserve invalid JSON across dismissal. Equal reads retain drafts and focus.

Separate raw drafts and frozen requests by owner, workflow, publication and entry. Correct confirmed rejection under new ID. Resolve loss by original ID. Close negative lookup atomically against late submission.

## Published versions

Review active plans before publishing. Default to pause or explicitly retain pinned version. Keep old bindings accessible. Enable new versions separately.

Show saved edits since publication with Undo. Hiding preserves records. Page immutable versions newest first (30). Inspect full read-only snapshots including nested nodes and captured refs. Compare against draft or between two bounded complete versions server-side. Fence stale selection.

Restore draft only with write access, current revision and guarded undo. Resolve/save local conflicts first. Legacy/plugin versions allow inspection only. Preserve concurrent edits and exact retry. Refresh clean baselines only. Require separate publication to execute. Retain publications, grants, plans and runs.

## Redi ownership

Prepare at launcher. Cancel on exit/access loss. Retain canvas, viewport and controls. First Send moves composer to owner thread with canonical attachments. Only accepted run entry closes designer, keeping thread/draft. Suspend embedded reader alone during readiness loss.

[Header island](../ui/flower-activity-companion.md#contextual-ask-flower) routes Ask to designer. Freeze workflow, revision, scope and endpoints at menu open. Focus removable reference. Only Send saves/submits. At-caret `@` offers files/directories without search or focus loss. Keep literal on cancel. Confirmed current pick stages reference at trigger only, granting neither input nor authority.

## Runs and delivery

[Run inspection](automation-run-inspection.md) owns execution history, transcript continuity, context and delivered files.

## Authorization and stability

Use global Floe dialogs with fixed actions. Escape/backdrop dismiss nested dialogs restoring focus and values. Fence late cadence previews. Searchable review grants exact capabilities only. Primary action resolves conflicts, publishes edits or runs an explicit clean version. Review unpublished actions. Allow existing trigger pause. Publication neither runs nor enables. Close before navigating to exact issue. Renew only confirmed pre-admission authorization failure without replay. Reconcile uncertainty by identity.

# Boundaries

[Editing](automation-definition-editing.md) governs merge and undo. Preserve base, draft and geometry in read-only conflict review. Show nested field/bulk choices, expandable values and focus next unresolved choice. Recompare edits and save/publish against resolved revision. Receipts keep Redi mounted. Local state grants nothing.

# Evidence

`internal/envapp/ui_src/src/ui/automation/` browser tests cover drag, menus, run/files, themes, native wheel input and Redi ownership. `EnvAutomationPage.readiness.browser.test.tsx` and `EnvAppShell.flowerCompanion.browser.test.tsx` cover readiness and companion ownership.
