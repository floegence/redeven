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

Delivery previews come from successful local `file_present` receipts of valid attempts. The canvas lists presented titles first; all output rows use the shared file browser icons for the actual file name or folder, independent of presentation title. The full title, source node and run-relative path remain in the presented row description. Other output files and folders follow without repeating presented paths. The collapsed panel retains its count and directory shortcut. Files still shows intermediates; current run policy governs every preview.

Workflows/Runs separates definitions/history. Global Runs includes archives; filter by owner/environment, title/ID/status before paging (50, newest insertion first). Workflow history stays scoped. Preserve snapshot titles, query/page/scroll/focus and fence stale requests/revisions. Rows show workflow/time/status/version; detail shows full ID/actions, Execution, Shared context and Files. Floe popover restores focus on Escape. Open workflow restores draft (not offered for archives); Back restores list.

One read-only Floe canvas retains viewport/selection/attempts without focus scroll. Progress excludes unknown/unstarted work. Choose actual items/iterations inline only when multiple; change closes child inspection. Cards show receipt/contribution or instructions, status and elapsed. Use full-frame selection and one retained read-only Flower owner; scope readiness to inspector. Canonical child inspection offers parent return; collapse technical detail. Independent steps use two columns, dependencies use edges.

Use blue active/green complete/red failure/amber pause with glyph/text, no strips. Animate only active glyph/incoming edge unless hidden or reduced motion. Parallel/loop waits show running for any executing descendant, otherwise actual pause/unknown; only parent receipt settles. Cards/frames/inspector agree without rewriting history.

One recovery dialog from failure/header offers whole-run retry, optional guidance and next action for active/unknown/stopped/exhausted. Unknown replies retain request for reconciliation; stale/denied offers refresh/edit. Keep prior transcript; follow new attempt after admission. Disconnected/read-only cannot admit.

Show up to six output previews and collapse/directory actions when available. Run ID and relative path drive shared Flower preview/Shell Downloads with bounded versioned reads and exact retry. Folders open retained run view, not generic machine paths. Retained links and media resolve exact historical aliases under current run owner; external references use ordinary policy. Compose routing before guarded adapter; no mutation of guarded methods or frozen authority getters. Scope/run change closes previews but preserves downloads. Stop polling when hidden/disconnected/terminal and fence stale replies. Up to 10,000 entries in batches of 200; refresh preserves directory/batch/focus, navigation resets batch. Sandbox legacy previews; keep artifact selection across polls, reset across runs.

# Boundaries

Run inspection reads retained execution, not the current draft. Display state, historical links, and output presentation never grant execution, broader file access or a write destination.

# Evidence

`internal/envapp/ui_src/src/ui/automation/runView.test.ts` covers nested state and canonical completion. `AutomationWorkspace.browser.test.tsx` covers history/selection/viewport and accessible state; `AutomationFlower.browser.test.tsx` covers canonical transcript/scroll. `pages/EnvAIPage.send.test.shared.tsx` exercises completed/failed nodes and file links through the guarded adapter.
