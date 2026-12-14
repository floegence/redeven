---
type: Gateway Contract
title: Gateway v6 independent device protocol
tags: [gateway, protocol, identity]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Gateway v6, authority epoch 70, defines independent client-device trust and Runtime attachments. Cloud machine management and publication are absent. Client public routes are pairing/challenge, pairing/complete, identity, catalog, access/open and access/service under /gateway/v6.

# Contract

## Identities and wire fields
The stable gateway_id is independent of Desktop connection_id. RuntimeAttachment uses attachment_id and attachment_version. Catalogs contain attachments; Gateway metadata contains endpoints and tls_root_pem shared by clients and Runtimes. Device identities are not user memberships. Internal package/file names do not add a Cloud or user authority.

Runtime-owned routes use /v6/attachment for invitation-exchange, join, cancel-join, update-endpoints, rotate, leave and connect. Current attachment certificate/version and signed Runtime service identity are required.

The public listener mounts no host-only invitation, code, device, network, attachment maintenance or operation-query route; OpenAPI declares each surface. Current private host proof grants both `ManageAttachments` and `ManageNetwork` as request capabilities, not device roles. Network settings, shared endpoints and attachment egress reevaluation check `ManageNetwork`; client trust administration also requires host proof. Private authentication is independent of device access, but verify supplied signatures and preserve address-proof audience. Trust schema 4 removes retired host classification without replacing identities; protocol v6, epoch 70 and attachment schema 6 are unchanged.

## Freshness and state
Runtime metadata versions do not gate attachment admission. Wire/authority mismatches fail explicitly; no old protocol translator or Cloud fallback is installed. Schema 6 attachment state rejects unsupported input unchanged. Expected attachment and policy versions fence relevant mutations; operation IDs recover known results and preserve uncertainty.

Private endpoint and settings writes require `expected_network_version` from the management catalog. A stale or missing value returns `NETWORK_VERSION_CONFLICT`. Member overrides compare `expected_egress_permission` and `expected_attachment_version`. Endpoint redemption recovers only the identical signed request until 24 hours after invitation expiry. Issuance reclaims expired receipts before checking capacity.

# Boundaries

[Device trust and operations](../gateway/gateway-client-access.md) owns credential bootstrap and private result recovery. [Optional Runtime Cloud egress](../gateway/gateway-cloud-access.md) owns network policy and route isolation.

# Evidence

- redeven:spec/openapi/gateway-v6.yaml — Current route and DTO inventory.
- redeven:internal/runtimegateway/protocol/openapi_contract_test.go
