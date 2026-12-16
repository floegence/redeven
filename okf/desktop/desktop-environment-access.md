---
type: Desktop Contract
title: Verified Environment access routes
tags: [desktop, gateway, runtime, identity, access]
lifecycle: contract
reviewed_at: "2026-11-02"
---
# Summary

Desktop associates Gateway routes only through trusted attachment ID, Runtime public ID and Gateway-key matches; health is independent. Names/URLs/renderer claims grant nothing. Local/Cloud ownership stays separate; missing/unverified routes require explicit replacement.

# Contract

## Runtime state identity
Each Runtime state directory owns an immutable Ed25519 seed in `access-identity.key`. Reject invalid keys or symlinks intact. Keep TLS, Gateway trust and Runtime authentication.

## Observation and grouping
Main binds entry ID to configured connection and verified identity. Gateway pairing uses `SHA256:` plus unpadded base64url SHA-256 of canonical trimmed Ed25519 SubjectPublicKeyInfo PEM. Registrations, members and Cloud bindings retain separate stores.

## Explicit default and one-time opening
Open uses the saved default, otherwise stable registration/first-observation order independent of probe or catalog timing. [Gateway access sessions](../gateway/gateway-access-sessions.md) isolates transports and reuses same-route sessions.

## Membership discovery and migration
Match signed v6 members to trusted Runtime summaries. Attachment needs local consent, grants no Cloud enrollment and leaves binding independent of route. Reject unsupported state intact.

# Boundaries

Share host-neutral contracts, projection/controller and list UI with [Web Center](../architecture/web-environment-center.md) without requiring its service or login. Display and route proofs grant no rights. [Gateway Desktop interactions](../gateway/gateway-desktop-interactions.md) governs connection, invitation, confirmation, management and local consent. Existing window and Runtime owners handle recovery.

# Evidence

- `redeven:internal/runtimeidentity/access_identity.go` - Source.
- `redeven:internal/localui/access_identity_test.go` - Tests.
