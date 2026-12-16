---
type: Architecture Contract
title: Container execution and operation observation
tags: [architecture, containers, operations, reconciliation]
lifecycle: contract
reviewed_at: "2026-11-09"
---
# Summary

Bind operations to exact engine, endpoint and resource. Distinguish storage, registry availability, rate limit, missing and denied errors with localized guidance and durable history. Preserve request and operation identity through uncertainty and reconnect. View closure never cancels work.

# Contract

## Operation ownership
### Admission and serialization
Key by engine, opaque endpoint ID, kind and canonical identity. Reject changed hashes under reused request ID.

### Exact recovery
Read exact ID or `by-request/<request_id>` beyond recent lists. Missing may mean pending. Never replay. `Container-Operation-Admission: rejected` applies only before storage, excluding storage failures.

### Execution, cancellation, and events
Service context spans queue to reconciliation. Only explicit API cancels. Unknown codes show generic localized failure with raw diagnostics. Timeout allows ongoing host work. Direct Desktop setup/start issues to native app and status recheck. Show actual transitions without percentages.

### Authoritative terminal observation
Reload exact resource or bounded inventory after execution. Neither presence nor absence permits replay.

### UI observation
Shell owns admissions, concurrent streams and invalidation. Settings/inventory observe. While uncertain block duplicates and reconcile exact request in background. Preserve history across same-owner reconnect. Retire on auth/Environment change. Fence by runtime, endpoint, view and generation against stale events and reads. Share cancel/state across layouts. Terminal polls refresh service/Runtime despite stream loss.

Cards show live progress. Portaled drawer owns scroll. Place history beside detail or horizontally above narrow detail. Stable pressed rows and IDs retain focus and detail DOM. Separate identity, cancel, duration, health and timeline. Keep active final step pending.

## Engine execution
Observe Docker/Podman independently; never probe inactive contexts or change global selection.

### Execution ownership
Every operation revalidates exact endpoint/resource; observation error is never empty project or successful removal.
Revalidate endpoint/resource each time. Observation errors cannot prove emptiness or removal.
### Image pull observation
Keep CLI endpoint and credential helpers. Unix dedicated pulls use terminal output and drain both streams continuously with bounded, control-stripped lines. Leave ordinary runners alone. Windows uses observed combined-pipe counters. Cancel owned process group. Never replay via fallback.

Sum observed compressed downloads. Wait for all uncached totals. Cached adds zero. Track extraction separately. Suppress unchanged redraws. Bound trailing errors including containerd unresolved-reference misses.

# Boundaries

Persist evidence only. Restart reconciles read-only and marks active work interrupted. Resolve internal endpoints afresh. Reject unsupported methods explicitly. [Native authority](container-resources-capability.md#authority) governs redaction and permission.

# Evidence

internal/containerresource/service.go owns service. internal/containerengine/runtime_detection_test.go, image_pull_stream_unix_test.go and cli_client_test.go cover detection, terminal/cancel/late failures and mixed unknown/cached/extraction accounting.
