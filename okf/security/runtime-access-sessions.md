---
type: Security Contract
title: Runtime access sessions
tags: [security, authentication, runtime, desktop, cookies]
lifecycle: contract
reviewed_at: "2026-11-19"
---
# Summary

Runtime accessgate owns validity and revocation. EnvAppShell marks only the connected client ready after access.status/access.resume succeeds. Replacement channels must confirm independently. Ignore late retired-channel success or failure. Remote Terminal catalogs use this readiness.

# Contract

## Session authority and lifetime
Under one lock authorize and register each channel with lifetime cancellation. Require verified private-management identity or ordinary login session ID. Reject caller `unlocked` claims. Restart clears sessions and unfinished operations, preserving committed authentication.

Restore local route marker after stored lease validation. Only live acquisition establishes private host identity. Keep Cloud leases and issuer origin in Runtime memory off the wire.

Local Env RPCs can arrive before registration. Await same-channel host activation independently of plugin readiness, then check each request's access and permissions. Cancellation or activation failure blocks dispatch. First catalog reads use the same connection without refresh or replay.

## Personal preference links

In Appearance an authenticated Env login requests a five-minute single-use code. Private Desktop reviews and grants sharing of navigation preferences and directory favorites. Keep both profiles. Either session can unlink. Bind Runtime and live login or verified Cloud member, issuer key and binding generation. Resolve per request and require observed link revision on writes to fence unlink. Cache only in browser memory. Exclude execution, plugin grants, workflows and Environment-wide Flower unread state.

## Browser Cookie scope and continuity
Only Local UI manages `redeven_local_access_<http|https>_<port>`. Ignore forwarded headers. Reserve validation feedback for wrong credentials. Distinguish transport errors and cooldowns.

## Desktop consumption and forwarding
Desktop Flower returns Runtime's exact cookie `name=value`, independent of bridge or forwarded port. Desktop Web Service handoffs require HttpOnly and SameSite=Strict.

# Boundaries

[Center entry](web-center-access.md) binds ordinary credentials, artifacts and resume to binding revision and device. Children add exact resource scope. Cookies only scope presentation. Center login cannot replace accessgate. Neither Center nor native transport grants Desktop management.

# Evidence

- `redeven:internal/localui/localui_e2e_test.go` - `TestLocalTerminalCatalogsWaitForHostActivation` holds activation behind an authenticated connection's first session, group and view reads.
- `redeven:internal/localui/access_cookie.go` - Source.
- `redeven:internal/localui/access_cookie_test.go` - Default/IPv6 authority admission; forwarded/foreign/retired names reject.
