---
type: Interaction Contract
title: Automation run history and execution inspection
tags: [automation, ui, execution]
lifecycle: contract
reviewed_at: "2026-12-17"
---
# Summary

Run inspection presents actual execution state, shared evidence and files without changing runtime authority. [Automation interaction](automation-interaction.md) owns authoring and publication; [workflow execution](automation-workflows.md) owns execution semantics.

# Contract

Lead with successful valid local `file_present` receipts showing title, node, relative path and type icon. Deduplicate other paths. Preview six at most. Retain count/directory shortcut collapsed. Include intermediates in Files. Check current policy per read.

Filter by owner/Environment, title/ID/status before paging 50 newest inserts first. Include archives globally. Scope workflow history. Restore snapshot title, query, page, scroll and focus. Detail shows ID, actions, Execution, Shared context and Files. Reopen active workflows only. Fence stale selection/revision.

Keep attempts on one read-only canvas with stable viewport, selection and local readiness. Select actual items/iterations inline, closing child inspection on change. Offer parent return. Exclude unknown/unstarted progress. Pair color with text/glyph for status, elapsed and receipt/contribution or instructions. Animate active work only when visible and permitted. Loops and parallel blocks reflect executing descendants, actual pause or uncertainty until parent receipt.

Server determines actions, affected steps and queue position. Separate effects from applicability. Preview scope (default whole run) and retries before revision-bound submit. Keep guidance/transcripts on conflict. Inspect unresolved calls by original ID. Loop limits or incomplete exports alone permit no retry. Fetch large results, instructions, evidence and legacy previews on demand. Require connected writable view to admit work.

Preview/download via bounded versioned reads by run ID and relative path. Open retained directories. Resolve aliases under current owner and external refs by normal policy before guarded routing. Keep frozen grants. Scope change closes previews only. Stop polling hidden, disconnected or terminal runs. Page 200 up to 10,000. Refresh retains focus/place. Navigation resets batching. Sandbox legacy previews. Preserve selection within run only.

## Model usage

Read authorized work-thread summaries through Floret ThreadUsageReader in batches of 128. Never accumulate snapshots. Count each bound thread once including failed retries, grouped by execution node and item. Exclude designer, title and unbound calls. Include cache writes once in uncached input. Divide cache reads by total request input only with complete coverage. Keep execution-wide input separate. Preserve legacy counts without inferring missing reports. Compare measured input/window pairs by ratio. Keep current estimates separate.

Visible workflow history requests one batch with `usage=1`. Keep positive native reasoning outside normalized output separate. Run usage loads on demand, keeps the canvas mounted and returns decimal strings with 50 sorted steps per page. Compare only matching version, entry, source, purpose and models. Retain the last sample on transport failure and clear on access loss.

# Boundaries

Read retained execution independently of draft. Display and history grant no execution, file access or write destination.

# Evidence

`internal/envapp/ui_src/src/ui/automation/runView.test.ts` covers nested state and canonical completion. `AutomationWorkspace.browser.test.tsx` covers history/selection/viewport and accessible state; `AutomationFlower.browser.test.tsx` covers canonical transcript/scroll. `pages/EnvAIPage.send.test.shared.tsx` exercises completed/failed nodes and file links through the guarded adapter.
