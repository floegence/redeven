---
type: Validation Guide
title: Control-plane capacity qualification
tags: [gateway, controlplane, validation, performance]
lifecycle: active_evidence
reviewed_at: "2026-11-02"
---
# Summary

Qualify 10,000 Runtime sessions against real Nginx/TLS/MySQL with canonical admission and production heartbeat/recovery. Pair client latency and recovery with independent server CPU, RSS, database, queue and challenge measurements. Missing infrastructure or metrics block acceptance.

# Contract

Run `scripts/run_controlplane_capacity.sh manifest.json private-results` on an independent host with valid artifact pools.

## Control heartbeat policy
Registration and successful heartbeats return session `heartbeat_policy` (`revision`, `interval_ms`, `offline_timeout_ms`). Reject older revisions. Conflicting equal revisions terminate the session.

# Boundaries

Outside commit/push. Restrict credentials to load host. Publish counts, timings and machine specs.

# Evidence

- `redeven:internal/agent/controlplane_capacity_qualification_test.go`
- `redeven:scripts/run_controlplane_capacity.sh`
