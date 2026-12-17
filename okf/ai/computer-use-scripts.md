---
type: Execution Contract
title: Computer script execution and semantic observations
tags: [ai, computer-use, scripts, accessibility]
lifecycle: contract
reviewed_at: "2026-12-17"
---
# Summary

One computer_exec is one Floret effect attempt. Each operation rechecks target/grant/cancel/control; live sampling retains canonical target and changed authority stops the confirmed prefix. Consent binds exact target/URL/lease. Factual observations never authorize replay or prove business success.

# Contract

## Authority and lifetime

Healthy namespace binds thread/turn/target;context_reset keeps target. Discovery/select/exec and explicit/saved/readonly primitives retain discovery. Retry uses source-Turn names/current grants/canonical preparation/requery. BatchExclusiveGroup rejects conflicting targets before input/across batches;inventory/unrelated tools may coexist,no alias/rebind/replay.

Require target(or saved binding),code,readable description;candidate_ref is not targetID. Bounds30s/50operations/8namespaces;ui.budget/final show remainder. Op51 rejects predispatch SCRIPT_OPERATION_LIMIT with operations exhaustion/reset/retained effects. Await/loops/same-target nav allowed,visual judgment remains model. No timers;const/let local,globalThis healthy only. NO_PROGRESS=no supported pending work,STALE_REFERENCE=invalid observation,neither permits retry. Unique missing/ambiguous fails,query0/timeout are data.

Host failure seals even caught,retires namespace/promises,preserves effects. Parse-only keeps namespace,post-start SyntaxError/fault retires jobs. Closed parse/execution/host_operation phase/method/field/expected/example/source-position,raw interpreter private,only known bad option names echo. Help supplies qualified signatures/observed roles/shapes/totals/unavailable globals,on-demand details,not business advice. CDP retains method/signed code. Only exact owner predispatch validated request/target proves action_executed:false;helper errors keep typed uncertainty. Cancel/deadline stays typed through pipes/interpreter with stop_reason/confirmed prefix;guest-reply failure cannot rewrite effects,no helper ACK/replay needed.

## Explicit invalidation/output

Readonly snapshot/observe/screenshot/locator (including pre-resolution) may on_invalidated:return only typed no-effect document change:invalidated/document_changed/stage/needs_observation,no content/preparation/input/takeover/cancel/revoked authority. Default throws,consumes budget,no completed_actions;model chooses next read,no auto retry/reset.

executed_action_indices records zero-based action_executed=true deliveries. Verify outcomes by observation. Partial browser query/table reads retain validated next_cursor. The model decides whether to page, wait or reobserve. No implicit replay.

Invocation read_outcomes<=50 indexes/actions/status/source/invalidation even emit:false,no locals/content/recovery. Successful totals/returned_count/truncated survive later faults;snapshot adds source loss/loaded-tree/root/limit before filtering. completed_reads indicates kind/scope,not image/current authority. Privacy removes content. Activity keeps zero-based failure/reset. Confirmed input followed by typed missing/ambiguous/unsupported read is retained action/unreadable content with actual failed-read kind;unknown/guest/input errors never neutralized.

Bounds:snapshot256KiB/helper512KiB/final1MiB/log64KiBUTF8/explicit observation384KiB. Logs encode array with independent budget,emit:false saves no log cost. Oversize rejects without emission,OUTPUT_LIMIT stops/resets retaining earlier output/reads/stage,not replay permission. Publish logs before next op;failed read discards own pixels/content/seals further calls/logs. Distinguish delivery outer/data.truncated from source-page loss,no readiness inference. Prefix retains tree/index/target,output_order indexes logs/observations/images,exact duplicate replacement only. output_limit reports stage/count/remaining,ui.budget JSON<=65536. emit only snapshot/observe/locator.snapshot;false preserves shape/identity/budget. Screenshot/help always emit,old images grant no coordinates.

Automatic tree_text is self-contained parent-first DFS/sibling order,32KiB including escaped metadata,URL/title4KiB each with loss/document. Legacy full/node structured. JSON-quote refs/roles/names/key-values against injection;indent ancestry,parent_ref sparse/depth>8,frame inheritance only full tree with explicit frame_absent. Preserve false/mixed/empty. source_truncated collection,output_truncated rendering,truncated either;node/full fields<=2000codepoints,linear accounting reserves omissions. Floret tokens/adapters collection remain owners,no advisor/diff.

## Verified browser edits

Browser locator fill with `verify:true` pins a role match by reading its ref before input, then checks the same field for exact equality within 1 s (up to 2,000 UTF-16 units). A failed check seals the script, even if caught. Click and fill can request `snapshot:true` or [lean output](computer-use-semantics.md#browser-presentation) with `snapshot:'lean'`. Both return `{receipt,snapshot}`. Budget each lookup, action, check and snapshot separately before dispatch. Ordinary calls add no reads. Match record identity, units and values before committing. Observe the business outcome separately, including delayed updates. A failed read preserves confirmed delivery and cannot repeat the action.

## Delivery and reads

[Read contract](computer-script-read-contract.md) owns validation/privacy/publication/actionability. Preflight invalidation=no dispatch/completed actions;ACK may still need fresh observation. Expose failed_checks/quads/stability/preparation/time,not recovery choice. Clipboard explicit,key/press rejects implicit shortcuts. Unique refs/subtree root bound. Image original-pixel coordinates need exact membership,crop grants no input. Trees controls,text prose,collections loaded data,images visuals;retain headings/units/period/scope/keys,no unseen-data/business-success inference.

Browser input uses first-quad center or supplied point,no alternate search;scroll_into_view=false,stability0..5000/default0. type inserts/fill replaces;window scroll/scrollAt(no click)/selector/doubleClick distinct. Browser text|value waits use string equals/timeout and visible textContent/value;completed wait survives guest fault. Drag integer0..5000ms straight held path,0 immediate,monotonic origin avoids accumulated waits not transport cost. Cancel/takeover/change releases at last confirmed point;sequence begins after down ACK,current authority,never replay unknown.

getByRole(role,{name?,exact?,root_ref?}) coexists legacy. Unique locator.text isolated HTML innerText<=12000Unicode with source/truncation,no visibility filter. Document/text/SVG capability-unavailable,no parent/body fallback. Immutable image handles bind frame/document despite metadata changes;global survives healthy namespace only. Downloads retain exportID/wait cursor,no reacquisition;screenshots direct,no path. Safe current snapshot(including emit:false)/screenshot clears needs_observation;input/stale/failure/uncertainty sets. Evidence not title determines status;takeover excludes content.

# Boundaries

No second history/recovery ledger. input_progress records partial facts,not effect completion. Changed authority requires explicit continuation.
# Evidence

computer_observation.go/computer_observation_text.go and tests own self-contained order/grammar/scope/native projection.

## Qualified browser batch example
For inspected URLs and unique Score region, emit each completed item before later failure. Independently establish scope/resource/period/coverage; navigation/node counts prove no readiness. Visual interpretation follows result.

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

TestComputerScriptExamplesQualification executes this exact batch/download through QuickJS/Runtime/installed Chromium:1.4MB exact download, one export/identity, three scores, retained state and screenshot. Image metadata is not path/PNG bytes. internal/ai/computer_script.go owns execution.
