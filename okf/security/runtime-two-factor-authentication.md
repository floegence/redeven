---
type: Security Contract
title: Runtime two-factor authentication
tags: [security, authentication, runtime, desktop, totp]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Runtime accessgate independently requires password then TOTP/recovery for browser/direct/Cloud sessions. These commands do not alter SSH keys, sshd policy, PAM, host passwords, or execution identity. Authentication state and secrets are not diagnostic export inputs.

# Contract

## Enrollment and management
Show one two-factor row in Desktop Environment Settings / Access. Restart before configuring MFA if next-start password differs, protecting newer saved authority.

## Session authority
MFA changes revoke ordinary authority via [Runtime access sessions](runtime-access-sessions.md), sole owner of deadlines, Cookie scope, refresh, challenges and native editor delegation.

## Persistence, replay and recovery
Private versioned `access-auth.sqlite` and initialized key supersede the retired verifier independently of transport authorization. Fail closed on deletion, corruption, unsafe modes, symlinks, unknown schema or key loss.

# Boundaries

Password-only challenges grant no ordinary data. Loopback, Cloud administrator claims and forwarding headers confer no private host authority. Recovery locks ordinary access until credential commit.

# Evidence

- `redeven:internal/accessgate/authentication_test.go` - Tests.
