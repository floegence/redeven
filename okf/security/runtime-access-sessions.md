---
type: Security Contract
title: Runtime access sessions
tags: [security, authentication, runtime, desktop, cookies]
lifecycle: contract
reviewed_at: "2026-11-19"
---
# Summary

Runtime accessgate alone owns validity/revocation. EnvAppShell binds remote access readiness to the exact connected client after access.status/access.resume succeeds. Each replacement channel must confirm access independently; late success or failure from a retired channel cannot authorize or disconnect its replacement.

# Contract

## Session authority and lifetime
The gate alone decides channel authorization when registering the channel and its lifetime cancellation callback under one lock. Callers supply verified private-management identity or an ordinary login session ID, never an `unlocked` assertion.

Runtime restart clears in-memory sessions and incomplete operations; it preserves committed authentication state.

Local application admission restores the local route marker after validating the stored lease. Private host attribution still comes from the live acquisition. Cloud session leases and their issuing origin belong to the Runtime process and are excluded from the wire contract.

Remote Terminal catalogs consume the shell's channel-specific readiness. On local direct connections, the carrier can accept an RPC before Runtime finishes registering the channel. Local Env RPCs wait for that channel's successful host activation, independently of plugin readiness, then run the usual per-request access and permission checks. A canceled handler or failed activation does not dispatch business work. The first catalog read completes on the same connection without user refresh or replay.

## Personal preference links

In Appearance settings, an authenticated Env sign-in can request a five-minute, single-use code. The private Desktop host reviews the sign-in and approves access to its navigation preferences and directory favorites. Both sessions can unlink. The Runtime preserves both original profiles. Links identify the Runtime and live login or the verified Cloud member, issuer key and binding generation. The Runtime resolves shared preferences per request. Writes carry the observed link revision so an outstanding edit cannot cross an unlink. The browser holds linked values in memory. Execution authority, plugin grants, workflows and the environment-wide Flower unread watermark retain their existing owners.

## Browser Cookie scope and continuity
Local UI alone issues, reads and clears `redeven_local_access_<http|https>_<port>`. Forwarded headers cannot select the scope.

Only an incorrect password or factor produces input validation feedback; transport failures and cooldowns retain their own messages.

## Desktop consumption and forwarding
Desktop Flower retains the complete Runtime-issued access-cookie `name=value` pair and returns it unchanged. It never derives the name from a bridge or forwarded client port.

No upstream platform capability changes are required for this product authentication policy.

# Boundaries

Owner-approved Web entry binds ordinary credentials and artifact/resume admission to binding revision and Center device; child artifacts add exact resource scope. Center login cannot replace Runtime accessgate or create Desktop management. [Center security](web-center-access.md) owns the independent entry authority.

Desktop Web Service handoff cookies are HttpOnly and SameSite=Strict.

Cookies isolate presentation scopes but cannot extend or create authorization.

Native transport never acquires trusted Desktop management identity.

# Evidence

- `redeven:internal/localui/localui_e2e_test.go` - `TestLocalTerminalCatalogsWaitForHostActivation` holds activation behind an authenticated connection's first session, group and view reads.
- `redeven:internal/localui/access_cookie.go` - Source.
- `redeven:internal/localui/access_cookie_test.go` - Default/IPv6 authority admission; forwarded/foreign/retired names reject.
