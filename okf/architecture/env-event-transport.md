---
type: Runtime Contract
title: Env App session event transport
tags: [architecture, env-app, transport, events]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

One Floe HTTP proxy per Env App session multiplexes built-in and plugin events outside the browser HTTP/1.1 pool. Features cannot retarget identity, consume parallel native slots or fork transport. Request priority alone cannot free slots. Redi uses one workspace stream across threads.

# Contract

## One session and one request path
Acquire via Floe Webapp on current Flowersec session with bounded SSE parser.

## Authority and resource lifetime
Limit local scope to Env App/plugin APIs plus plugin CSRF and expected-management-revision headers. Require matching signed plugin authority and upload cap remotely. Preserve successful responses until read.

## Observation and recovery
Retain transport and cancellation regression tests.

# Boundaries

Observers inherit upstream, session and transport. Ending observation leaves work running.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/services/sessionHTTP.ts` - Source.
