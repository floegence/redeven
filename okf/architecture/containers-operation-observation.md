---
type: Architecture Contract
title: Container execution and operation observation
tags: [architecture, containers, operations, reconciliation]
lifecycle: contract
reviewed_at: "2026-11-09"
---
# Summary

Preserve operation and request IDs across reconnects and uncertainty. Localize storage, registry, rate limit, missing and denied errors. Keep history. Closing a view never cancels work. Service context spans queue through reconciliation. Cancel only via explicit API.

# Contract

## Operation ownership

### Admission and serialization
Key by engine, opaque endpoint ID, kind and canonical identity. Reject changed hashes for reused request IDs.

### Exact recovery
Read exact ID or `by-request/<request_id>` beyond recent lists. Missing can mean pending. Never replay. Use `Container-Operation-Admission: rejected` only before storage, excluding storage failures.

### Execution, cancellation, and events
Localize unknown failures generically with raw diagnostics. Host work may outlast timeout. Direct Desktop setup/start to native app and recheck. Show transitions without percentages.

### Authoritative terminal observation
Reload exact resource or bounded inventory. Observations never authorize replay.

### UI observation
Shell owns admissions, streams and invalidation. Settings/inventory observe. Block duplicates until exact request reconciles. Keep history on same-owner reconnect. Retire on auth/Environment change. Fence reads/events by runtime, endpoint, view and generation. Share cancel/state across layouts. Poll terminal outcomes to refresh service/Runtime despite stream loss.

Show progress on cards. Scroll in portaled drawer. Place history beside detail or above on narrow screens. Stable pressed rows/IDs retain focus and detail DOM. Separate identity, cancel, duration, health and timeline. Keep active final step pending.

## Engine execution
Observe Docker/Podman independently without probing inactive contexts or changing global selection.

### Execution ownership
Revalidate endpoint/resource each time. Observation errors cannot prove emptiness or removal.

### Image pull observation
Keep CLI endpoint/helpers. For Unix pulls only, drain both terminal streams continuously into bounded lines without controls. Windows uses combined-pipe counters. Cancel owned process group. Never fall back to replay.

Sum compressed downloads after all uncached totals arrive. Cached adds zero. Separate extraction. Skip unchanged redraws. Bound trailing errors including unresolved containerd refs.

# Boundaries

Persist evidence only. Restart reconciles read-only and marks interruptions. Resolve endpoints afresh. Reject unsupported methods. [Native authority](container-resources-capability.md#authority) owns redaction and access.

# Evidence

`internal/containerresource/service.go`, `internal/containerengine/runtime_detection_test.go`, `image_pull_stream_unix_test.go` and `cli_client_test.go` cover discovery, cancellation and pull accounting.
