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

Update snapshot fields and generated schemas together to avoid reconnect loops on unknown keys. The current `compatibility_contract.json` requires epoch 77, with 9–76 admitted for upgrade only. Selected earlier requirements still apply.

- Epoch 35. Require peers supporting explicit [reasoning](../ai/model-reasoning-runtime.md#selection-controls) `on` for Flower and Desktop model sources alongside default, off, effort and budget.
- Epoch 59. Desktop and Env App share the OpenAI picker. Saved registries require [account selection or new registration](../ai/chatgpt-account-lifecycle.md#account-lifecycle). Upgrade old Desktop before Flower access.
- Epoch 65. Require backend `default_fetch_source` in [provider search policies](../ai/model-web-search.md).
- Epoch 67. Append new pins to [endpoint order](../ui/flower-thread-sidebar.md). Confirm only complete matching changed ranks and revisions.
- Epoch 71. [Gateway status](../gateway/gateway-desktop-interactions.md) exposes collections only. Separate durable joining/joined/removal from per-attachment controller phases. Stopped Runtime cannot report connected.

# Boundaries

Portal fences Provider authorization. Gateway versions fence only their attachment and transport. Gateway neither manages Runtime lifecycle nor supplies startup prerequisites. No v1 lifecycle fallback.

# Evidence

- `redeven:internal/runtimeservice/snapshot.go:1` - Source.
