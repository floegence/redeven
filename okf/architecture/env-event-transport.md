---
type: Runtime Contract
title: Env App session event transport
tags: [architecture, env-app, transport, events]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

One Floe HTTP proxy runtime multiplexes all built-in and plugin events per Env App session outside the browser HTTP/1.1 pool. Features cannot retarget identity, consume parallel native slots or fork transport. Request priority alone cannot release those slots.

# Contract

## One session and one request path
Shell subscriptions use Floe Webapp acquisition on the current Flowersec session and its bounded SSE parser.

## Authority and resource lifetime
Local issuance limits scope to Env App and plugin APIs plus plugin CSRF and expected-management-revision headers. Require matching signed plugin authority and upload cap remotely. Never reset successful responses before consumption.

## Observation and recovery
Flower keeps one workspace stream across thread changes. Retain transport and cancellation regression coverage.

# Boundaries

Observers inherit upstream, session and transport. Ending observation leaves background work running.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/services/sessionHTTP.ts` - Source.
