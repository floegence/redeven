---
type: Desktop Contract
title: Verified Environment access routes
tags: [desktop, gateway, runtime, identity, access]
lifecycle: contract
reviewed_at: "2026-11-02"
---
# Summary

Pair Gateway routes by trusted attachment ID, Runtime public ID and Gateway key. Keep health independent and Local/Cloud ownership separate. Replace missing or unverified routes explicitly. Names, URLs, route proofs and renderer claims grant no authority.

# Contract

## Runtime state identity
Each state directory owns immutable Ed25519 seed `access-identity.key`. Reject symlinks/invalid keys intact. Preserve TLS, Gateway trust and Runtime authentication.

## Observation and grouping
Main binds entry ID to connection and verified identity. Gateway fingerprint is `SHA256:` plus unpadded base64url SHA-256 of trimmed canonical Ed25519 SubjectPublicKeyInfo PEM. Store registrations, members and Cloud bindings separately.

## Explicit default and one-time opening
Open by saved default or stable registration/first-observation order regardless of probe/catalog timing. [Gateway sessions](../gateway/gateway-access-sessions.md) isolate transports and reuse same-route sessions.

## Membership discovery and migration
Match signed v6 members to trusted Runtime summaries. Attachment requires local consent without Cloud enrollment or route-dependent binding. Reject unsupported state intact.

# Boundaries

Share contracts, projection/controller and lists with [Web Center](../architecture/web-environment-center.md) independently of its service/login. [Gateway interactions](../gateway/gateway-desktop-interactions.md) governs invitations, connection, management and consent. Window and Runtime owners handle recovery.

# Evidence

- `redeven:internal/runtimeidentity/access_identity.go` - Source.
- `redeven:internal/localui/access_identity_test.go` - Tests.
