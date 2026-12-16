---
type: Runtime Contract
title: Product RPC request encoding
tags: [architecture, rpc, filesystem]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Redeven codecs construct JSON; Flowersec validates/dispatches. File creation preserves empty content and omitted encoding; absent options stay omitted, explicit false/empty retain meaning. Invalid input fails before dispatch and needs codec repair, not retries or weaker validation.

# Contract

## Optional filesystem fields
Omit undefined options on list, read, write, mkdir, delete and copy.

Check JSON values before session RPC serialization, which silently drops undefined fields.

# Boundaries

[Runtime transport](runtime-transport-dependencies.md#transport-composition) owns sessions. Never retry automatically after an unknown outcome.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/protocol/redeven_v1/codec/fs.ts` - Source.
- `redeven:internal/envapp/ui_src/src/ui/protocol/redeven_v1/codec/fs.test.ts` - Tests.
