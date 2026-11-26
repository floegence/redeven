---
type: Product Design Proposal
title: Plugin build visibility
tags: [ui, plugins, authoring, preview]
lifecycle: active_evidence
reviewed_at: "2026-11-09"
---
# Summary

Live build-phase visibility remains a proposal. Existing successful-artifact auto-preview/history use published APIs; faster polling cannot expose unreported phases. Keep one canvas and compact factual status. Decoration/screenshots establish neither progress nor a useful intermediate milestone; upstream authoritative events must precede product adoption.

# Contract

Proposed: show reported phase, elapsed time and bounded Checks output in the existing canvas. Preserve iframe/input and close/comment review. Distinguish failure, cancel, approval and disconnect; reconcile the exact attempt without replay. No estimated percentage or focus-stealing console.

# Boundaries

Upstream must publish authenticated workspace/attempt snapshots with monotonic revisions, actual/skipped phases, outcome/artifact, bounded queues and restart interruption. Add cursors only for measured need; gaps reread, stale events never roll back. Retain process/package/cancel authority and credential isolation. Product localizes those facts and pins exact history; neither decoration nor milestones guarantee latency.

# Evidence

3.24.1 stored running then settled stages. November 9 on 3.25.1 qualified real-model comment, replacement, history and reload, not interaction before turn completion. `author.go`, PluginCreationWorkspace, embedded skill and upstream pipeline own current behavior. Qualification still needs upstream backpressure/restart, product slow/failure/reconnect and interactive model milestone/comment/Apply/install with cold/warm timing.
