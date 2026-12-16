---
type: Gateway Contract
title: Gateway device trust and host operations
tags: [gateway, security, access]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Paired devices receive independent Gateway access, never accounts, roles or host-management grants. Verify HTTPS using only that CA, then signed Gateway identity before persisting device trust. Never disable TLS or install global CAs. Packages expire after ten minutes; consumption admits no second device.

# Contract

## Invitations
Runtime invitations require host issuance, Runtime login and consent. Client package rdgc1, purpose redeven-gateway-client, version 1 carries one-use secret, exact Gateway ID/key, scoped CA and expiry. Reject wrong purpose, unknown fields, invalid trust or expiry.

Only identical completion recovers response loss. Desktop/Center store CAs independently. Names confer no trust. Revoke closes only that device's channels.

Default to first published address until edited. Preserve drafts. Reselect withdrawn choices. Offer Network and return for empty lists. Show revoked key immediately on confirmation. Retry list reads independently.

## Private management
Local/SSH/container adapters prove host credentials on private socket. Public URLs grant device access only. Derive both capabilities per verified request, never from device roles. manage_attachments covers invitations/removal, manage_network endpoints/listeners/Host limits/egress/reevaluation. Require current proof for issue/list/revoke/receipts. Desktop deregistration preserves service and data.

List all public keys and support individual revocation, even host-paired or historical host_managed keys. Trust schema 4 migrates 1–3 atomically before readiness, preserving identity/access/revocations. Reject unsupported state unchanged.

Verify optional signatures independently of host proof. Pin signed identity to requested audience. Apps/service identity require admitted keys even privately. Self-revoke preserves host recovery. Only explicit reauthorization with fresh key restores access. Refresh, challenges and old receipts cannot.

## Mutation recovery
Bind private writes to X-Redeven-Operation-ID. Host-only 0600 journal stores intent before effect and response after, capped at 1024 operations/24h. Same ID/route/body returns saved result. Changes conflict. Read via private POST /gateway/v6/operations/query. Receipts may include packages. Exclude journal from public responses and diagnostics. Never replay after expiry.

Interrupted effects without receipts return OPERATION_RESULT_UNKNOWN. Desktop privately retains ID and queries lost replies. Clear confirmed failures. Unknown/expired stays fenced with visible ID until explicit review for that verified Gateway. CLI exposes ID on failure and supports --operation-id and operations query --operation-id. Join/rotation/Cloud route/enrollment keep domain receipts. Refresh never submits consent.

# Boundaries

Gateway owns transport trust. Runtime authenticates and executes. Center handles plaintext as trusted proxy and requires independent entry protection and owner-approved bindings.

# Evidence

- redeven:internal/environmentcenter/offline_gateway_test.go
- redeven:internal/runtimegateway/protocol/client_access_test.go
