---
type: Interaction Contract
title: Automation canvas and run inspection
tags: [automation, ui, canvas]
lifecycle: contract
reviewed_at: "2026-11-10"
---
# Summary

Automation uses a Flower-first infinite canvas for generic task/control graphs. Progressive settings and real run files share the product's existing Floe surfaces. [Workflow execution](automation-workflows.md) owns the runtime and authorization contract.

# Contract

The library uses the shared resource header above scrolling starters, search, filters and graph previews. Reads/polling wait for authenticated Environment readiness; disconnect cancels observations and fences late results without unmounting the editor. Recovery reloads data without replaying mutations. Loading never claims an empty collection; read failures offer explicit retry. The editor uses published Floe InfiniteCanvas, FloatingWindow and SurfaceFloatingLayer. A scheduler clock identifies Automation; work types use distinct colored glyphs. A colored bottom dock contains only the six generic controls. Cards drag by their body, with no grip or edge glow. Ports support click or pointer-captured drag connections, snapping and cancellation; selectable curves support keyboard deletion and undo. Text/URL references can be dropped on cards or pasted into the reference surface. Nested blocks open a scoped canvas with breadcrumbs, preserving independent viewport/layout state. Viewport and node positions live in owner/environment/workflow-scoped UI storage, not the execution definition. Definition and layout edits share bounded undo/redo; tab changes retain the canvas and history.

Separate floating inspectors own nodes and workflow settings. Titles edit inline, types use the titlebar and dependencies use node chips. Starters use the user's language; schema fields retain machine names. Task instructions and references lead; advanced fields expose the actual tool catalog and structured contracts. Trigger inspectors own daily time/timezone, intervals, capacity, overlap and termination. Manual run input uses schema-derived fields, displays schema/trigger defaults, omits cleared optional values and preserves drafts, field identity, focus, selection and invalid JSON through equivalent background definition refreshes. Object forms and raw JSON retain the published trigger input type. Typed tool/parallel/condition fields synchronize JSON; removing nodes/items clears only obsolete validation. Invalid parameter text survives closing an inspector, with scoped validation across nested blocks. JSON, schemas and execution limits expand on demand; workflow settings prioritize goal, model and directory.

Blank workflows show name, settings, a centered Flower composer and a secondary dock; execution controls appear when steps exist. First submission moves the same composer into a floating conversation; existing history restores the transcript. Manual placement dismisses the entry without losing drafts. Flower owns content/draft identity; Floe owns presence, interrupted transitions and reduced motion. Closing retains content beyond exit; initial entry follows the canvas tab. The global companion yields as on Tessiven while ordinary chat drafts remain mounted.

Format-2 runs expose all real intermediate/output files while work is active, with directory navigation, authenticated download and the existing file preview/browser. Directory reads support up to 10,000 entries, matching the expanded-step ceiling. The list initially renders 200 rows and exposes subsequent batches on request. Polling requires a ready workspace, preserves the current directory and visible batch across run refreshes and stops on terminal runs; navigation resets the visible batch. Reconcile file rows by path so background refresh retains keyboard focus and existing row owners. Runtime history includes nested execution items with bounded presentation. Legacy artifact review retains sandboxed previews and downloads; selection survives polls but resets across runs. Empty delivery omits unavailable controls. Schedule, authorization and conflict windows keep actions in fixed footers. Windows retain presentation through exit/reopening; closed layers stay inert. Pickers/checkboxes use published Floe controls. Cadence edits invalidate even late previews. Authorization uses a searchable live tool catalog and separates routine configuration from workflow management; deletion requires global modal confirmation. Conflict review compares properties/steps, with full definitions on demand. History uses compact rows with expandable results. Scheduling, grants, history, context and artifacts remain distinct, responsive, localized actions.

Conflicts retain drafts; rebasing requires saved-version review, replacement is undoable and concurrent writes still conflict. Late loads/saves preserve edits; polls cannot regress run revision. Local drafts, layouts and offline intents grant no execution authority.

# Evidence

- `internal/envapp/ui_src/src/ui/automation/AutomationWorkspace.browser.test.tsx`: real pointer connections, keyboard undo, nested editing, references, trigger fields, typed run input, file preview, responsive themes and accessibility.
- `AutomationFlower.browser.test.tsx`: canonical composition and retained drafts.
- `EnvAutomationPage.readiness.browser.test.tsx` and `EnvAppShell.flowerCompanion.browser.test.tsx`: authenticated startup/reconnect and companion ownership.
