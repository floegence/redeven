---
type: Interaction Contract
title: Automation run history and execution inspection
tags: [automation, ui, execution]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Run inspection presents actual execution state, shared evidence and files without changing runtime authority. [Automation interaction](automation-interaction.md) owns authoring and publication; [workflow execution](automation-workflows.md) owns execution semantics.

# Contract

Library Workflows/Runs navigation separates definitions from execution history. Global Runs lists owner/environment-bound cursor pages of 50 across all workflows, including archived definitions; workflow history remains scoped. Both use newest-first immutable insertion order. Global search (execution title or ID) and status filtering happen before pagination; execution snapshot titles survive draft renames. Rows show workflow/time/status/version and retain full IDs in details. Searches, pages, scroll and focus survive opening/returning from another workflow; stale reads and canceled openings cannot navigate. Archived workflows retain inspection without an authoring link. Rows open identity/actions and Execution, Shared context and Files tabs. Full metadata uses a Floe popover with Escape/focus return. Open workflow restores drafts; Back restores list page/scroll/focus. Late responses cannot retarget instances or regress revisions.

One read-only execution canvas retains viewport/selection/attempts across polls. Floe owns its transformed viewport; native focus and scroll-into-view cannot introduce a second scroll offset. Progress excludes unknown/unstarted work. Blocks select actual items/iterations inline; changes close child inspection. Cards show explicit receipt/contribution summaries or instructions, status and elapsed time; initial framing preserves readability. One canonical read-only Flower owner survives node/attempt switches, refresh, resource tabs and closure. Readiness stays inside the inspector; wrappers fill its bounds and accept pointer input. Other controls expose runtime facts; retry history/errors/review remain inspectable.

Execution cards and expanded block frames use restrained semantic surfaces/borders: blue activity, green completion, red failure and amber pauses/attention, with text and distinct status glyphs. No decorative side/top status strips or glows; selection has a separate crisp outline. Only the activity glyph and incoming connection animate; hidden canvases pause motion and reduced motion stops it. A parallel/loop attempt internally waiting for child receipts displays running, recursively including nested blocks. When no child executes, an actual unknown/review/waiting pause remains visible. Only the block's own receipt settles it; child completion/failure never manufactures a parent outcome. Cards, expanded controls and the current attempt header agree; historical attempts retain their recorded state. This presentation does not rewrite runtime state or progress accounting.

Failed tasks and the run header open one temporary recovery dialog with explicit whole-run scope, optional Flower guidance and the next action for active/unknown/stopped/exhausted work. Submission retains its exact request on uncertain replies; refresh reconciles the receipt, and stale or unauthorized responses offer refresh or workflow editing rather than a disabled dead end. Recovery keeps historical transcripts readable; the inspector follows the current attempt after admission. Read-only and disconnected clients cannot admit work.

Control inspectors lead with compact child rows, actual state and explicit result summaries. Rows open canonical child work and retain a parent return action. Instructions and technical receipts are collapsed; raw control JSON is never the primary result. Independent nested execution steps use two-column rows, while dependent graphs keep their edges. Expanded selection outlines the complete frame, without a second outline around the heading. Multiple items/iterations retain their inline picker; one group needs no picker.

The canvas shows six actual output previews, collapse and directory access. Run ID/relative-path reads power the shared Flower preview and Shell Downloads with bounded chunks, version checks, cancellation and exact-source retry. Output folders open the retained run file view, not a generic machine-path browser; a custom Environment outside Home requires no broader file permission. Execution Flower message links and inline media use the same retained run mapping, including exact pre-relocation paths; external reference files keep ordinary file policy. Scope/run changes close previews while admitted downloads retain their source. Reads fence stale responses, retain path owners and stop polling while hidden/disconnected/terminal. Intermediate files retain authenticated downloads/previews. File reads support 10,000 entries in render batches of 200; refresh retains directory/batch/owners/focus, navigation resets the batch. Legacy previews remain sandboxed; artifact selection survives polls, resets across runs. Empty delivery omits unavailable controls.

# Evidence

`internal/envapp/ui_src/src/ui/automation/runView.test.ts` covers nested activity, pauses, invalidation and authoritative completion. `AutomationWorkspace.browser.test.tsx` in that directory covers history navigation, semantic state surfaces, selection/viewport continuity, reduced motion and accessibility. `AutomationFlower.browser.test.tsx` covers canonical transcript inspection and scrolling.
