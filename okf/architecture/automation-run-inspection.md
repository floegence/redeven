---
type: Interaction Contract
title: Automation run history and execution inspection
tags: [automation, ui, execution]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Run inspection presents actual execution state, shared evidence and files without changing runtime authority. [Automation interaction](automation-interaction.md) owns authoring and publication; [workflow execution](automation-workflows.md) owns execution semantics.

# Contract

List successful local `file_present` receipts from valid attempts first, with title, source node, run-relative path and actual file-type icon. Deduplicate remaining outputs by path. Preview up to six; retain count/directory shortcut when collapsed. Files includes intermediates. Current policy governs every read.

Filter owner/Environment and title/ID/status before paging (50, newest insertion first); global history includes archives, workflow history stays scoped. Preserve snapshot title and list query/page/scroll/focus on return. Detail exposes ID, actions, Execution, Shared context and Files. Reopen only non-archived workflows. Fence stale selection/revision.

Inspect retained attempts on one read-only canvas with stable viewport, selection and local Flower readiness. Inline selectors distinguish actual items/iterations; changing selection closes child inspection. Offer parent return. Exclude unknown/unstarted work from progress. Show status, elapsed and receipt/contribution or instructions. Use text/glyph plus color; animate active work only when visible and motion permitted. Parallel/loop status follows executing descendants or actual pause/unknown; only parent receipt settles it.

Derive available actions, affected steps and queue position on the server. Show original effects separately from result applicability. Preview requirement scope (whole run by default) and retry work before submitting against the observed revision. Preserve guidance and transcripts through conflicts. Inspect unresolved calls by original identity. A loop limit or incomplete export alone offers no retry. Fetch large results, instructions, evidence and legacy previews on demand. Disconnected or read-only views cannot admit work.

Preview/download by run ID and relative path via bounded versioned reads. Open directories in the retained run. Resolve historical aliases under current owner, external refs under ordinary policy; compose routes before the guarded adapter. Never mutate frozen authority. Scope change closes previews, not downloads. Stop polling hidden, disconnected or terminal runs. Page up to 10,000 entries in batches of 200; refresh retains place/focus, navigation resets batching. Sandbox legacy previews; retain artifact selection across polls only within the same run.

# Boundaries

Run inspection reads retained execution, not the current draft. Display state, historical links, and output presentation never grant execution, broader file access or a write destination.

# Evidence

`internal/envapp/ui_src/src/ui/automation/runView.test.ts` covers nested state and canonical completion. `AutomationWorkspace.browser.test.tsx` covers history/selection/viewport and accessible state; `AutomationFlower.browser.test.tsx` covers canonical transcript/scroll. `pages/EnvAIPage.send.test.shared.tsx` exercises completed/failed nodes and file links through the guarded adapter.
