---
type: Runtime Contract
title: Runtime Service snapshot
tags: [architecture, desktop, runtime-service, compatibility]
lifecycle: contract
reviewed_at: "2026-11-02"
---
# Summary

Runtime reports service protocol, independent component version, compatibility epoch, capabilities, readiness and workload identity to Desktop and Local UI. Desktop controls lifecycle through verified target-host transport, placement bridge and lifecycle coordinator.

# Contract

Update snapshot and generated schemas together to prevent unknown-key reconnect loops. `compatibility_contract.json` requires epoch 77 (9–76 upgrade only). Retain these requirements.

- 35. Support explicit [reasoning](../ai/model-reasoning-runtime.md#selection-controls) `on` alongside default, off, effort and budget for Redi and Desktop sources.
- 59. Desktop and Env App share OpenAI picker. Require [account selection or new registration](../ai/chatgpt-account-lifecycle.md#account-lifecycle) for saved registries and upgrade old Desktop before Redi.
- 65. Require backend `default_fetch_source` in [provider search policies](../ai/model-web-search.md).
- 67. Append [endpoint order](../ui/flower-thread-sidebar.md) pins. Confirm only complete matching changed ranks and revisions.
- 71. [Gateway status](../gateway/gateway-desktop-interactions.md) exposes collections only. Separate durable joining/joined/removal from attachment phases. Never report stopped Runtime connected.

# Boundaries

Portal fences Provider access. Gateway versions govern attachment and transport only. Gateway supplies no Runtime lifecycle or startup requirements. No v1 fallback.

# Evidence

- `redeven:internal/runtimeservice/snapshot.go:1` - Source.
