---
type: Runtime Security Contract
title: Runtime artifact spend and control pool
tags: [architecture, runtime, security, artifacts]
lifecycle: contract
reviewed_at: "2026-11-30"
---
# Summary

Each control or data credential can be spent once, even if it arrives in several differently serialized grants. Persist idempotent bootstrap/top-up identities; reject stale, duplicate, malformed, expired or cross-environment responses. Replenishment and relinking are explicit.

# Contract

Before control/data connect, atomically fsync a tombstone for Flowersec `Artifact.LookupKey()` in the lease callback. Keep beyond the longest accepted credential despite earlier envelope expiry. For legacy records lacking keys, wait past readable expiry and five minutes from write.

Legacy `Direct` lacks durable Portal sequence authority. Replace with a revoked digest tombstone and require relinking.

# Boundaries

Portal digest verifies delivery bytes. Only the Redeven ledger records spend. Channel, generation, sequence, label or JSON changes confer no reuse.

# Evidence

- `redeven:internal/agent/agent.go:1149` - Source.
