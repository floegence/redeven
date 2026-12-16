---
type: Gateway Contract
title: Gateway access sessions
tags: [gateway, desktop, access, security, sessions]
lifecycle: contract
reviewed_at: "2026-11-02"
---
# Summary

Desktop reaches joined Runtime over its outbound Flowersec Gateway connection; Gateway forwards to fixed application entry without dialing a Runtime URL. Entry expiry never shortens established sessions. Revoking a client closes its live streams and fences its pending artifacts.

# Contract

## Reverse application streams
After consent Runtime redeems its invitation with its own identity and opens persistent Flowersec to unified public TLS. Gateway relays through a reverse ByteStream there, with bounded buffers and cancellation.

Preserve TLS, WebSocket, streaming and secure cookies.

## Application and management separation
Route reverse streams to Runtime's public handler without Desktop management markers.

Catalog access grants no process operations.

## Limits and revocation
Include pending opens in the 32 business connections per member and 1,024 total. Enforce per-member isolation.

Use Flowersec cancellation and relay. Preserve other clients and Runtime attachment. Require fresh keys on reauthorization to exclude old artifacts.

Cloud authorization preserves Gateway streams. See [Cloud egress](gateway-cloud-access.md) for local cancellation.

# Boundaries

Gateway controls bounded reverse admission and relay only. Exclude lifecycle commands, arbitrary egress and additional direct transports.

# Evidence

- `redeven:internal/gatewaymembership/listener.go`
- `redeven:internal/gatewayflow/budget.go`
