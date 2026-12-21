---
type: Execution Contract
title: Computer script execution and semantic observations
tags: [ai, computer-use, scripts, accessibility]
lifecycle: contract
reviewed_at: "2026-12-17"
---
# Summary

Each computer_exec is one Floret effect attempt. Bind consent to target, URL and lease. Recheck target, grants, cancellation and control per operation, including live sampling. Authority changes stop at the confirmed prefix and require explicit continuation.

# Contract

## Authority and lifetime

Scope namespaces by thread/turn/target. context_reset keeps target. Discovery survives selection, execution and explicit/saved/readonly calls. Retry uses source-Turn names, current grants, canonical preparation and requery. BatchExclusiveGroup rejects cross-batch target conflicts pre-input, allowing inventory and unrelated tools.

Require target or saved binding, code and readable description. Reject candidate_ref as targetID. ui.budget and final report remaining limits (30 s, 50 operations, 8 namespaces). Reject op 51 predispatch with SCRIPT_OPERATION_LIMIT, exhaustion, reset and prior effects. Support await, loops and same-target navigation without timers. Scope const/let locally, globalThis to healthy namespaces. NO_PROGRESS (nothing pending) and STALE_REFERENCE (invalid observation) forbid retry. Unique failures stop. Empty queries and timeouts return data.

Parse failure keeps namespace. Post-start SyntaxError, faults and caught host failures seal calls and retire namespace/jobs. Report closed parse/execution/host_operation phase, method, field, expected, example and position. Hide interpreter output. Echo only known bad options. Help lists qualified signatures, roles, shapes, totals and unavailable globals. Keep CDP method/signed code. Only owner-validated predispatch request/target proves action_executed:false. Carry uncertainty, cancel/deadline, stop_reason and prefix through pipes/interpreter. Failed guest replies preserve effects without helper ACK.

## Explicit invalidation/output

On typed document changes before preparation/input, snapshot/observe/screenshot/locator (even pre-resolution) allow on_invalidated:return with invalidated/document_changed/stage/needs_observation only. Exclude takeover, cancel and revocation. Default throws, consuming budget without completed_actions, retry or reset.

executed_action_indices lists zero-based confirmed deliveries. Keep validated next_cursor on partial browser query/table reads.

read_outcomes records ≤50 indexes, actions, status, source and invalidation even with emit:false. Exclude locals, content and recovery. Preserve successful totals/returned_count/truncated across faults. Snapshots add prefilter source loss, loaded tree, root and limit. completed_reads records kind/scope alone. Activity preserves zero-based failure/reset. Keep confirmed action plus unreadable content and actual read kind on typed missing/ambiguous/unsupported reads. Never neutralize unknown, guest or input errors.

Cap snapshot/helper/explicit observation at 256/512/384 KiB, final at 1 MiB, UTF-8 log array at 64 KiB and ui.budget JSON at 65536 bytes. Reject oversize before emission. OUTPUT_LIMIT stops and resets, preserving earlier output/reads, tree/index/target and output_limit stage/count/remaining. Publish logs before next operation. Failed reads discard own content/pixels and seal calls/logs. Separate outer/data.truncated from source loss. output_order indexes logs/observations/images with exact duplicate replacement only. Only snapshot/observe/locator.snapshot support emit:false. Preserve shape, identity and log charges. Screenshots/help always emit. Old images grant no coordinates.

Automatic tree_text uses parent-first DFS and sibling order. Cap at 32 KiB including escaped metadata with 4 KiB each for URL/title, loss and document. Keep legacy full/node structured with fields ≤2000 code points. JSON-quote refs, roles, names and key-values. Indent ancestry, add parent_ref for sparse trees or depth >8. Inherit frames only in full trees with explicit frame_absent. Preserve false/mixed/empty. source_truncated marks collection, output_truncated rendering and truncated either. Reserve omissions linearly. Adapters collect facts. Floret counts tokens.

## Verified browser edits

With `verify:true`, pin role match by ref before fill. Check the same field for exact equality within 1 s (≤2,000 UTF-16 units). Failed verification seals even if caught. Click/fill accept `snapshot:true` or [lean output](computer-use-semantics.md#browser-presentation) via `snapshot:'lean'`, returning `{receipt,snapshot}`. Budget each lookup, action, check and snapshot before dispatch. Ordinary calls add no reads. Verify identity, units and values before committing. Observe business outcomes separately, including delayed changes.

## Delivery and reads

Apply [read checks](computer-script-read-contract.md). Report failed_checks, quads, stability, preparation and timing. key/press rejects implicit clipboard shortcuts. Bind unique refs/subtree root. Require exact uncropped image membership for pixel input. Preserve headings, units, period, scope and keys.

Use first-quad center or supplied point. Default scroll_into_view=false and stability 0 (0..5000 ms). type inserts, fill replaces. Distinguish window scroll, scrollAt without click, selector and doubleClick. Text/value waits compare string equals against visible textContent/value with timeout. Preserve completed waits across guest faults.

Drag for integer 0..5000 ms along a straight held path after down ACK and authority check. Zero releases immediately. Monotonic origin limits accumulated waits, excluding transport. Cancel, takeover or change releases at last confirmed point.

Keep getByRole(role,{name?,exact?,root_ref?}) alongside legacy. Unique locator.text returns isolated HTML innerText ≤12000 code points with source/truncation regardless of visibility. Document/text/SVG fail capability-unavailable without fallback. Immutable image handles bind frame/document across metadata changes. Keep exportID and download wait cursor without reacquisition. Screenshots return directly without paths. Safe current snapshot (even emit:false) or screenshot clears needs_observation. Input, staleness, failure or uncertainty sets it. Takeover excludes content.

# Boundaries

input_progress reports partial facts only. No duplicate history, recovery, rebinding or replay.

# Evidence

computer_observation.go, computer_observation_text.go and tests cover order, grammar, scope and native projection.

## Qualified browser batch example
Use inspected URLs and unique Score regions. Emit immediately. Verify scope, resource, period and coverage independently.

<!-- qualified-browser-batch -->
```javascript
globalThis.batchScores = [];
for (let page = 1; page <= 3; page++) {
  await browser.navigate('https://example.test/report?page=' + page);
  const value = await ui.getByRole('region', {name: 'Score', exact: true}).text();
  ui.assert(!value.truncated && Number.isFinite(Number(value.text)));
  batchScores.push(Number(value.text));
  log({page, score: Number(value.text)});
}
globalThis.batchTotal = batchScores.reduce((sum, value) => sum + value, 0);
log({scores: batchScores, total: batchTotal});
await ui.screenshot();
```

TestComputerScriptExamplesQualification covers QuickJS/Runtime/installed Chromium, exact 1.4 MB download, one export/identity, three scores, state and screenshot (metadata excludes paths/PNG). See internal/ai/computer_script.go.
