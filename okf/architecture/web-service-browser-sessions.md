---
type: Runtime Contract
title: Web service browser routing and authorization
tags: [architecture, desktop, port-forward, security, ui]
lifecycle: contract
reviewed_at: "2026-11-20"
---
# Summary

Registry access mode selects protected unified proxy or Desktop loopback; current Environment/forward authority governs every handoff. Backend normalization accepts `3000`, `:3000` and absolute/scheme-less HTTP(S) with exact `localhost`, numeric `127.0.0.0/8` or `::1`. Renderer checks are feedback only.

# Contract

## Browser sessions
- Open explicit Redi HTTP(S) loopback links including history via unsaved Web Services sessions. Require activation and current Environment Execute. Preserve copy address. Reserve browser popup before admission or use protected Desktop window. No direct navigation or restart. Fence Environment changes.
- Local UI proxies `/pf/<forward_id>/...`. Remote entry requires one-time authorized `pf-<forward_id>` origin. See [loopback](#desktop-loopback) and [Desktop windows](../desktop/web-service-browser-window.md).
- Verify managed `open-session` results. [Operation progress](managed-service-operation-progress.md) owns feedback.

## System browser authorization
- Require private bridge header. Cap at 128 in-memory entries and 256 sessions, one per bridge authority/forward for 12 hours or shutdown. Evict expired then oldest. Loopback HTTP cookies carry independent random authority without Secure.
- Preserve root-relative assets, app `/pf/*`, same-protocol/port redirects, queries, fragments and WebSockets. Derive paths only from exact private origin. Local compatibility disables browser handoff and mode switching.

## Desktop loopback
- Only `port_forwards.access_mode` selects mode. Deny Electron credentials, private `pf-*` substitutions and new unified sessions to system browsers.
- Bind `127.0.0.1:0` only. Native/placement bridges need canonical numeric loopback and exact `/pf/<forward_id>/`. Remote routes keep authorized `pf-*`. Never buffer streams or oversized replies for rewriting.
- Isolate random gateway credentials. Auth failure permits neither mode change nor direct dial. Require explicit [reprepare](managed-web-service-opening.md).

# Boundaries

[Web Center](web-environment-center.md) isolates services/editor on sibling origins with server-side parent credentials, no child Env APIs and same-origin workers under pinned editor and authenticated Runtime framing policy.

Keep temporary forwards in memory until Save. Never recreate expired/unknown IDs. Retain popup without direct fallback or device heuristics.

Scope cookie to one origin. Separate Local UI, Provider/Gateway, Flowersec and Desktop credentials. No public fallback, `/pf/<id>` conversion, persistence or alternate proxy. Preserve IPC/startup. Compatibility prevents ambient access only, without cross-user isolation, direct access, RBI, public listening, Local UI login or app authentication.

# Evidence

- `redeven:internal/portforward/service.go` - Source.
