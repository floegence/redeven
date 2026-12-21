---
type: Interaction Contract
title: Automation run history and execution inspection
tags: [automation, ui, execution]
lifecycle: contract
reviewed_at: "2026-12-17"
---
# Summary

Inspect actual runs, evidence and files independently of drafts. See [authoring](automation-interaction.md) and [execution](automation-workflows.md). Use one read-only canvas across attempts. Retain viewport, selection and local readiness. Stop polling hidden, offline or terminal runs.

# Contract

Lead with valid successful local `file_present` receipts (title, node, relative path, type icon). Deduplicate other paths. Preview up to six. Collapse to count and directory shortcut. Files includes intermediates. Check policy per read.

Filter by owner/Environment and title/ID/status before paging 50 newest inserts first. Include archives globally. Scope workflow history. Restore snapshot title, query, page, scroll and focus. Show ID, actions, Execution, Shared context and Files. Reopen active workflows only. Fence stale selections/revisions.

Switch items/iterations inline. Close child inspection and offer parent return. Omit unknown/unstarted progress. Pair color and text/glyph for status, elapsed and receipt/contribution or instructions. Animate visible active work when allowed. Blocks mirror execution, pause or uncertainty until parent receipt.

Server supplies actions, affected steps and queue position. Separate effects and applicability. Preview scope (default whole run) and retries. Submit against revision from connected writable view. Keep conflict guidance/transcripts. Inspect unresolved calls by original ID. Loop limits or incomplete exports alone never permit retry. Load large results, instructions, evidence and legacy previews on demand.

Bound versioned preview/download by run ID and relative path. Open retained directories. Resolve current-owner aliases and external policy before guarded routing. Preserve frozen grants. Scope change closes previews only. Page 200 up to 10,000. Refresh keeps focus/place. Navigation resets batching. Sandbox legacy previews. Scope selection to run.

## Model usage

Batch 128 authorized Floret ThreadUsageReader summaries. Count each bound work thread once, including failed retries, by node and item. Never add snapshots or include designer, title or unbound calls. Count cache writes once in uncached input. Divide cache reads by total request input only with complete coverage. Separate execution input, current estimates and positive native reasoning outside normalized output. Preserve legacy counts without inferring reports. Compare measured input/window ratios.

Fetch visible history once with `usage=1`. Load run detail on demand without unmounting canvas. Return decimal strings, 50 sorted steps per page. Match version, entry, source, purpose and models before comparison. Keep last sample on transport failure, clear on access loss.

# Boundaries

History grants no execution, file access or write destination.

# Evidence

See `internal/envapp/ui_src/src/ui/automation/runView.test.ts`, `AutomationWorkspace.browser.test.tsx`, `AutomationFlower.browser.test.tsx` and `pages/EnvAIPage.send.test.shared.tsx` for run history and links.
