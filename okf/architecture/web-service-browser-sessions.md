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
- Env App opens explicit Flower HTTP(S) loopback links through Web Services address sessions, including history. Require user activation and current Environment Execute. Preserve original copy address. Never save or restart. Use protected Desktop window or reserve browser popup before admission. Never navigate directly. Fence Environment changes.
- Local UI proxies `/pf/<forward_id>/...`. Remote entry uses one-time authorized `pf-<forward_id>` origin. See [loopback](#desktop-loopback) and [Desktop windows](../desktop/web-service-browser-window.md).
- Verify managed `open-session` results. [Operation progress](managed-service-operation-progress.md) owns feedback.

## System browser authorization
- Mint only via private bridge header. Cap in-memory entries at 128 and sessions at 256. Evict expired then oldest. Loopback HTTP cookies omit Secure and carry independent random authority.
- Allow one session per bridge authority/forward for 12 hours or until shutdown.
- Preserve root-relative assets, app-owned `/pf/*`, same-protocol/port redirects, queries, fragments and WebSockets.
- Derive relative paths from exact private origin only. Local compatibility disables browser handoff and mode switching.

## Desktop loopback
- Only `port_forwards.access_mode` selects mode. Deny Electron credentials, private `pf-*` substitutions and new unified sessions to system browsers.
- Bind `127.0.0.1:0` only. Native/placement bridges need canonical numeric loopback and exact `/pf/<forward_id>/`. Remote routes keep authorized `pf-*`. Never buffer streams or oversized replies for rewriting.
- Isolate random gateway credentials. Auth failure permits neither mode change nor direct dial. Require explicit [reprepare](managed-web-service-opening.md).

# Boundaries

[Web Center](web-environment-center.md) isolates services/editor on sibling origins. Parent credentials stay server-side. Deny Env APIs to children. Pin editor instance and admit same-origin workers under authenticated Runtime framing policy.

Temporary forwards stay in memory until Save. Never recreate expired/unknown IDs from input. Browser Env keeps popup. Exclude direct fallback and device heuristics.

Cookie admits one proxy origin only. Keep Local UI, Provider/Gateway, Flowersec and Desktop credentials separate. No public fallback, `/pf/<id>` conversion, persistence or alternate proxy. Preserve IPC/startup contracts.

Compatibility blocks ambient browser access without providing cross-user isolation, direct access, RBI, public listening, Local UI login or app authentication.

# Evidence

- `redeven:internal/portforward/service.go` - Source.
