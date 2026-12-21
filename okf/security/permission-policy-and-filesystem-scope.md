---
type: Security Contract
title: Permission policy and filesystem scope
tags: [security, permissions, filesystem, runtime]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Runtime policy caps every authorized session. Repository rule discovery, structured reads and delivered files use the same descriptor checks. Local policy intersects the session grant with the active scope on every read, even after control-plane authorization.

# Contract

## Mechanism
Intersect local read/write/execute bits with session caps, canonical scope and OS permissions. Preserve read-only roots. Persist product audit only. Redeven owns no approval queue, receipt, revision, generation or recovery lifecycle.

## Descriptor-based reads

`Registry.OpenRead` reauthorizes each path, rechecks the selected root and walks canonical components through pinned `os.Root` handles. Reject symlink substitution and compare opened identities before returning the descriptor. Use its metadata.

# Boundaries

Files follows [absolute navigation](../ui/filesystem-picker-navigation.md#product-presentations). Browser state, Home hints, UI and provider metadata grant nothing. Multi-call generation cannot authorize, bypass approval or reschedule.

# Evidence

- `redeven:internal/config/permission_policy.go` - Session caps.
- `redeven:internal/filesystemscope/open_read.go` - Descriptor walk.
- `redeven:internal/filesystemscope/open_read_test.go` - Root and path replacement.
