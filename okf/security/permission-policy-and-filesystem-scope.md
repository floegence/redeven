---
type: Security Contract
title: Permission policy and filesystem scope
tags: [security, permissions, filesystem, runtime]
lifecycle: contract
reviewed_at: "2026-11-08"
---
# Summary

Runtime policy is authoritative even after control-plane session authorization. Repository-rule discovery, structured file reads and delivered-file reads use Registry.OpenRead. It resolves current policy, rechecks the selected root, walks canonical components through pinned os.Root handles, rejects substituted symlinks and compares opened identities before returning a descriptor.

# Contract

## Mechanism
Intersect local read/write/execute bits with session caps, canonical scope and OS permissions. Preserve read-only roots. Persist product audit only. Redeven owns no approval queue, receipt, revision, generation or recovery lifecycle.

## Descriptor-based reads

Use descriptor metadata. Reauthorize every pathname read.

# Boundaries

Files follows [absolute navigation](../ui/filesystem-picker-navigation.md#product-presentations). Browser state, Home hints, UI and provider metadata grant nothing. Multi-call generation cannot authorize, bypass approval or reschedule.

# Evidence

- `redeven:internal/config/permission_policy.go:11` - Source.
- `redeven:internal/filesystemscope/registry.go` and `redeven:internal/filesystemscope/registry_test.go`
