---
type: Interaction Contract
title: Automation canvas and run inspection
tags: [automation, ui, canvas]
lifecycle: contract
reviewed_at: "2026-11-25"
---
# Summary

Automation combines a Flower-first editor with read-only run canvases. Drafts, selection and focus survive navigation, polling and inline expansion. This contract owns library management, transcript continuity and delivery access; [workflow execution](automation-workflows.md) owns runtime authority and published Floe owns surface mechanics.

# Contract

## Library and authoring

Workflows and Runs share the Automations title row. Center the switcher where space permits and keep it on the same row at narrow widths. Switch immediately and retain both views' state. Move one selection surface and briefly fade in the incoming view without moving its layout; skip both effects for reduced motion.

The library separates publication badges from unfinished execution; terminal results belong in history. Retain focus and menus during owner-scoped updates. Right-click, keyboard and overflow expose the same authorized edit/run/Flower/settings/history and confirmed deletion.

Blank canvas places Flower above the current scenario cards; the template library does not list historical drafts. Selecting a card inserts localized defaults without scrolling or stealing focus; My draft returns to the current workflow's free text. Guided creation asks one question at a time. Free drafts, attachments, refs and starters stay independent. Keep five editor lines and one horizontal parameter row. Only bracketed cadence/path/mode is editable; reject stale picks. Use placeholders until path selection. Open from text/chip or Alt+Down. Restore selected files; snapshot on publication. Dashed links are not dependencies and removal never deletes sources.

Persist starters on save, edited return, publication or Send; only Send submits. Retry the same create identity/payload; rebase in-flight edits on its receipt. JSON order and retired format-2 paths are not editable. MCP publication labels discovered tools but grants exact callable IDs. Authenticate reads; disconnect fences observations without unmount or replay. Distinguish loading, empty and failure.

Extensions require a saved workflow. Name it below the dialog title; scope every tab to its owner. Keep tabs and actions above one scrolling list; align gutters and stack search above actions on narrow screens. Retain filters and frame across tabs. Escape returns from nested editors to the catalog, then to the settings launcher.

Floe owns canvas/window/layer mechanics. Ports click/drag/snap/cancel; wide-hit curves support exclusive selection, keyboard/pointer menus and undoable removal. No grips/glows. References accept text/URL paste/drop. Expand parallel/loop blocks inline with scoped IDs, viewport and retained local positions; collapsed children are inert. Animate frames/neighbors/curves unless reduced motion; dragging translates structural layout without overlap feedback. Owner/environment/workflow UI state and bounded undo persist across tabs without definition writes. Null/omitted dependencies draw no edge.

Separate persistent node inspection (title/type/dependencies, scrolling instructions/refs, fixed Ask Flower/removal) from transient settings. Prioritize goal/model/inputs; internal run paths aren't editable. Publication owns export, triggers own cadence/timezone/capacity/overlap/termination. Run forms use schema/trigger defaults, omit cleared optionals and explain validation on submit. Equal reads preserve fields/drafts/focus. Sync typed JSON without coercion; clear only obsolete errors. Keep invalid JSON through closure and disclose schema on demand.

Reserve node-title space before actions appear. Align actions for references, prerequisites and advanced settings. Offer only eligible same-scope predecessors, show an inline empty state and remove links from chips. Flower selects available run tools; the inspector neither lists tools nor requests grants. Keep fixed-tool bindings and arguments until explicit conversion to instructions. Offer automatic, text, list and record results with named required fields, without writing JSON. Viewing a format never rewrites custom constraints.

## Published versions

Only saved edits newer than publication appear as pending with Undo; publication hides the review, not the record. Toolbar/library history opens above the retained editor and Flower, with a horizontal strip on narrow screens. Page 30 immutable publications newest first; load a complete selected snapshot. Read-only nested canvases disclose instructions/references/definition. Server comparisons support current draft or two complete bounded publications with captured references. Distinguish loading, empty and failure; fence stale selection.

Restore is an explicit write-authorized, revision-bound undoable draft edit. Expose Save or conflict review first when needed; saving cannot restore. Legacy/plugin versions remain inspectable only. Keep concurrent/local edits and exact retry identity. Restore/publication atomically update the baseline, clearing only clean caches. No mutation of publications, grants, plans or runs; publish explicitly before execution.

## Flower ownership

Opening the designer keeps the canvas, viewport and publication controls in place. Only its launcher indicates thread preparation; leaving the editor or losing access cancels it. Entering execution after starting a run closes the designer, preserving its thread and draft for explicit reopening. Canceled input or rejected runs leave it open. Embedded Flower reads suspend locally, not at the Activity page boundary.

Blank flows center Flower with name/settings and secondary dock; steps enable execution controls. First Send moves the same composer into conversation via idempotent owner-bound preparation with canonical attachments. Preserve drafts through manual placement, exit and history restore; transcript scrolls above composer during resize/growth. Transparent readiness/context wrappers follow the canvas tab. Floe owns presence/motion; the [header island](../ui/flower-activity-companion.md#contextual-ask-flower) dispatches Ask to the designer. Ask freezes workflow/revision/scope/edge endpoints at menu open and focuses a removable reference; late actions never retarget, and only Send saves/submits.

Typing `@` in the designer offers file or directory selection at the caret without taking focus or searching. Fit the menu to its localized labels, with compact desktop rows, touch-sized targets and a single inset highlight following the menu corners. Further typing, Escape or cancel leaves the literal text intact. A confirmed pick removes only that `@` and stages a removable Flower reference for Send, not a workflow input or permission grant. Ignore results for a changed draft or owner.

## Runs and delivery

[Run inspection](automation-run-inspection.md) owns instance lists, execution-state presentation, transcript continuity, shared context and files. Authoring and run inspection share canvas mechanics without sharing mutable definitions or execution authority.

## Authorization and stability

Settings, schedule, publication and change review use global Floe Dialogs with one scrolling body and fixed actions. Escape (nested menus first) or backdrop dismisses without effects; restore focus and preserve values. Use Floe placement, motion, pickers and checkboxes. Cadence changes fence late previews. Review exact capabilities with searchable tools, never widened authority.

One primary action: review conflicts, publish drafts/changes, or run an explicit clean version. Show Save only for edits or starter persistence; republish via menu. Unpublished library actions, empty history and inactive triggers route to publication; existing triggers can still pause. Publication neither executes nor enables triggers. Keep issues in-dialog with exact node/settings links. Issue navigation and explicit Start after success dismiss the modal before opening the inspector/input; otherwise background is inert. Confirmed pre-admission authorization failure opens renewal without replay; uncertain effects keep exact identity. Explain read-only/disconnect; confirm deletion separately. Localize except technical field names.

# Boundaries

Conflict review keeps base/draft and canvas geometry. Server recursively merges only disjoint fields; overlap requires explicit field/bulk choices keyed by nested IDs. Show compact side-by-side strikeouts/additions and checked choices (ordinary diffs use +/-), node titles for order, three-line excerpts and expandable exact values. Keyboard scrolling and a fixed remaining-count footer focus the next unresolved choice. Review writes nothing; compare again after edits. Save/publish only after revision-bound resolution, with guarded inverse undo. Keep receipts visible without remounting Flower and failures actionable. Local state grants nothing.

# Evidence

`internal/envapp/ui_src/src/ui/automation/` browser tests cover drag, menus, run/files, themes, native wheel input and Flower ownership. `EnvAutomationPage.readiness.browser.test.tsx` and `EnvAppShell.flowerCompanion.browser.test.tsx` cover readiness and companion ownership.
