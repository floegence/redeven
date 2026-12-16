---
type: Gateway Contract
title: Independent Gateway service
tags: [gateway, security, access]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Gateway independently owns attachment/device admission/relay without Cloud account, cached authority or public Internet. Cloud alone owns membership/organizations/roles. Gateway has no Cloud machine/Namespace/renewal/delegated-publication/command ownership.

# Contract

## Authority ownership
Gateway owns identity, keys, attachments, policy and transports. Runtime consents and owns TLS, password, MFA, sessions, Host restrictions and optional Cloud enrollment. Verify device, host and app independently. Admin, addresses and observations grant no Runtime rights. Desktop/Web Center own directory, opening and separate client IDs. Catalogs describe attachments only. Outage affects routed traffic only. Cloud AI gateway is separate.

## Public and private endpoints
One HTTPS origin serves pairing, identity, catalog, app admission, invitations, enrollment, mTLS attachment and optional restricted egress. Require matching identity across origins. Check Host before protocol. Exclude management and operation queries.

Linux/macOS use private credential and 0600 Unix socket in temporary 0700 directory, reachable via SSH/container bridge. Headers and loopback grant no access. Windows manages remote/container only without native service or named pipe.

## State and lifecycle
Gateway wire epoch 70 and attachment/policy schema 6 are independent of Runtime observation epoch 71. Reject unsupported state or retired cloud-access.json before identity creation or rewrite. Desktop schema 5 migrates locator to connection_id preserving gateway_id pin and credentials. Trust schema 4 drops host classification only, retaining identities and revocations.

Host maintenance ignores stale observations and client admission. Update/reinstall replaces only package. Reject unsupported state unchanged.

Host-only configuration-reset requires explicit existing root, --confirm, stopped service and verified trust. Check paths before archiving attachment/network/hooks/retired-Cloud/operation config under private configuration-history/reset-*. Keep identity and revocations. Durable marker blocks startup/reset. Roll back ordinary failures. Preserve marker and archive on uncertainty without replay. Reconnect and reconfigure. Desktop confirms separately, verifies package before reset and starts/reconnects via host.

Persist sole-member removal with replacement consent. Runtime drains on startup, replacement or explicit retry regardless of connections. Bound attempts and back off. Clear only confirmed attachment generations. Report queue length in membership status. Offline CLI replacement and retry also drain.

Save/refresh/pair/join cannot start service. Desktop removal preserves attachments and service. Release metadata is diagnostic. Runtime releases cannot alter Gateway authority.

# Boundaries

Published Flowersec owns invitation/controller/ByteStream/relay/HTTPS mechanisms; Redeven owns product identity/consent/policy/adapters. No sibling links/copied transport/Go replacements.

# Evidence

internal/gatewayservice/public_endpoint_test.go verifies pairing/public-route exclusion; host_admin_test.go checks socket+credential/spoof denial. cmd/redeven-gateway/configuration_reset_test.go verifies explicit reset/locks/paths/trust/catalog recovery.
