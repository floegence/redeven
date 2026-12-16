---
type: Gateway Contract
title: Gateway network settings
tags: [gateway, network, security, desktop, migration]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Verified host admin atomically saves share endpoints/listeners/Host restrictions. Desktop Settings shows the saved listener bindings separately from active addresses. A pending restart exposes an explicit review action using the same Gateway lifecycle confirmation and progress as card maintenance.

# Contract

## Configuration ownership
`POST /gateway/v6/network-settings` requires current host proof for one bounded settings object.

Derive `network_version` from one private snapshot of bindings, hosts, endpoints and forwarding mappings. Compare under lock for settings or endpoint writes. On conflict keep draft for reload or merge edited fields over reviewed catalog. Save explicitly without restart. CLI endpoint files accept original `--network-version`.

Map forwarded HTTPS origins to local bindings for end-to-end TLS. Auto-pair one explicit public URL and sole binding on creation. Edit mappings live for unchanged listeners. Removing a share address drops its mapping. Adding never grants forwarding. Invite with public addresses only. Check TLS, original HTTP authority and one-use authorization.

Report active ephemeral port separately from configured `:0`.

After startup failure, confirmed host reinstall accepts 1–16 explicit unique bindings. IPC and host validate before mutation. Fingerprint bindings and review separately from destructive rebuild. Never auto-select after error. Ordinary reinstall repairs occupied ports preserving configuration and recovery archive. Listener-only edits preserve TLS authority without requiring or publishing endpoints. Fresh setup supports multiple bindings.

# Boundaries

## Request Host restriction
Empty default accepts all Hosts. Ignore forwarded headers.

Private Unix socket requires host credential and rejects browser Origin. Public TLS excludes management.

## Durable upgrade and recovery
Attachment schema 6 owns allowed_hosts, endpoints and egress. Reject other versions and malformed networks read-only. Atomically replace state before memory update.

# Evidence

- `redeven:internal/gatewaymembership/network.go`
- `redeven:internal/gatewaymembership/network_test.go` — Restart, authority retention, binding checks, drift rejection and failed-write rollback.
