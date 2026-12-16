---
type: Gateway Contract
title: Optional Runtime Cloud egress
tags: [gateway, security, access]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Cloud is optional Runtime functionality. Route operations retain an operation ID, expected revisions, target fingerprint, confirmation and queryable result. Changing an attachment, certificate, route or Cloud identity invalidates previous consent. An unknown result queries the original operation.

# Contract

## Independent enrollment
Runtime owns one Cloud association, owner-issued setup and Flowersec controller. Gateway consent cannot enroll Cloud. Require explicit Gateway ID unless only one attachment exists. Cloud route never selects default attachment for lookup/removal. Pre-enrollment route selection uses route/association revision zero. Verify actual Cloud target at enrollment.

Cancellation preserves commits.

## Local egress
Default empty destinations deny egress. Host admins configure exact canonical host:port and per-attachment inherit/allow/deny. Reject wildcards, URLs, paths, duplicates and malformed authorities. Evaluate attachment.admit, access.open and egress.open independently of Cloud approval.

Require current attachment certificate, valid credentials and local policy. Flowersec HTTPSProxy carries inner HTTPS without exporting Runtime keys. Reject private resolved destinations except opt-in isolated test fixtures. Exclude unrestricted and global proxy changes.

Compare original permission and attachment version on edit. CLI supports `--expected-egress`. Retain failed bulk drafts and per-row conflicts. Preserve raw Desktop input through review. Check line numbers, duplicates and 64-entry limit before confirmation.

Disable closes only egress reservations. Attachment removal closes all dependent streams. Expiry and stale timers cannot restore policy. Copy destination lists into snapshots.

`effective_egress_allowed` reflects attachment/override/hook policy. CONNECT authority survives reverse loss until attachment removal, certificate replacement or policy revocation. Forwarding still requires destinations. Only successful preflight proves momentary reachability.

Reevaluate requires manage_network and checks committed egress for selected attachment version only. Preserve drafts. Skip health/Cloud enrollment tests. Access.open remains per session.

## No fallback or cross-path revocation
Registration, recovery, transport and enabled official-platform traffic use selected route or report unavailable. Never dial directly on failure. Cloud logout or user/binding removal preserves Gateway trust, attachments and Environment passwords/MFA. Check Cloud authorization and Runtime security independently.

# Boundaries
Cloud owns users, roles and resource bindings. Runtime owns enrollment and sessions. Gateway admits devices and constrains forwarding without Cloud notifications, Namespace delegation or publication state.

# Evidence

- redeven:internal/gatewayegress/controller.go

- redeven:internal/gatewayegress/controller_test.go — Egress-only revocation and stale-timer isolation.
- redeven:internal/gatewayegress/isolation_test.go — Isolated Runtime reaches a fixture only through authenticated Gateway proxy.
