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
`POST /gateway/v6/network-settings` requires current verified host management proof and saves one bounded settings object.

The private catalog derives `network_version` from saved bindings, allowed hosts, endpoints and forwarding mappings in one snapshot. Both settings and endpoint-only writes compare that version under the store lock. A conflict retains the draft for explicit reload or field-level merge against the reviewed catalog. Merge keeps edited fields and takes other fields from the catalog. Saving requires another explicit action and never restarts the service. CLI endpoint files can specify their original `--network-version`.

For TCP port forwarding with end-to-end TLS, map each forwarded HTTPS origin to its local listener binding. A new Gateway with a single explicit public URL and one binding registers that pair. Network settings can add, move or revoke mappings without restarting an unchanged listener. The share-address inventory cannot grant forwarding: removing an address drops its mapping. Membership invitations carry public addresses, not listener topology. TLS, original HTTP authority and one-time session authorization still apply.

A runtime-selected ephemeral port is reported as an active address rather than replacing the configured `:0` binding.

When the service cannot start, verified host maintenance can pass explicit bind addresses through a confirmed reinstall. The IPC and host owner validate one to sixteen unique bindings before mutation; the lifecycle fingerprint includes the bindings. No address is chosen after an error. Rebuild confirmation reviews bindings separately from the destructive reset. Ordinary reinstall can correct an occupied port while preserving configuration and the existing recovery archive. Listener-only host changes preserve TLS authority and do not require or publish share endpoints; fresh configuration accepts multiple bindings.

# Boundaries

## Request Host restriction
The default empty list accepts all request Host names. Forwarded headers cannot expand the list.

The private Unix host administration socket requires its host credential and rejects browser Origin. The unified public TLS listener mounts no management route.

## Durable upgrade and recovery
Attachment state schema 6 owns allowed_hosts, endpoints and local egress policy. Other versions and invalid network shapes fail read-only. Atomic state replacement owns the save boundary; a write failure cannot install partial network settings in memory.

# Evidence

- `redeven:internal/gatewaymembership/network.go`
- `redeven:internal/gatewaymembership/network_test.go` — Migration, preserved member authority, future rejection and failed-write rollback.
