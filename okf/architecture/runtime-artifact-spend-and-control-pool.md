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

The Portal delivery digest verifies the exact artifact bytes. It is not the credential identity. Before either a data or a control connection can proceed, the lease callback atomically records and fsyncs a tombstone derived from Flowersec's opaque `Artifact.LookupKey()`. A change in channel, generation, sequence, label or JSON encoding cannot grant another use. The tombstone outlives the longest accepted credential even if the envelope expires earlier. Old records without a lookup key cannot be translated: wait until both the recorded expiry (if readable) and the five-minute credential window since the record was written have elapsed.

A legacy local `Direct` config has no matching Portal-side durable sequence authority, so Redeven erases it into a revoked digest tombstone and requires relinking instead of importing it as usable capacity.

# Boundaries

This concept owns Redeven's durable spend ledger and control-artifact pool. Product channel, generation, sequence, and wrapper labels cannot create another burn identity, and legacy direct configuration cannot be imported as usable capacity.

# Evidence

- `redeven:internal/agent/agent.go:1149` - Source.
