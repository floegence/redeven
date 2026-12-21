---
type: Runtime Contract
title: Desktop Web Service browser window
tags: [desktop, managed-services, security, ui]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Env App requests a Web Service window through the trusted Shell bridge. Desktop manages protected views and navigation on Runtime-authorized routes, rejecting invalid navigation. Retry marked failures locally without reauthorization or restarting the app.

# Contract

Show service origin/current path. Hide listeners, private hosts, `/pf/<id>`, Forward IDs, tickets and bootstrap routes. [Managed opening](../architecture/managed-web-service-opening.md) owns first navigation. Respect app menus, omit Ask Redi and restrict native fallback to editable or selected text.

Marked failures distinguish connected Environment from stalled service. Show port, collapse details and suggest logs on recurrence. Explicit Reload/Reconnect retries the same authorized target locally. Recover auth via entrance. Application mode hides addresses but shares admission, route, partition, reuse and cleanup.

Strip app proxy-error headers. Only Runtime `X-Redeven-Proxy-Error: port-forward-reserved-path` on main-document HTTP 404 warrants localized scriptless replacement. Collapse reason and projected path/query/fragment. Copy only from current host document, edit only toolbar. Forbid retry, browser escape, mode changes and nested Environment access. Retain across themes/locales until navigation.

### Remembering a managed service login

Require fixed entrance from trusted Env root via native local bridge at exact `pf-<forward>.localhost` origin. Bind Desktop user data, Environment/account, independently verified instance, forward, target and hostname. Names/ports grant nothing. Other routes stay temporary. System browsers own logins.

Separate site and credential consent. Transfer only live host-only persistent app cookies from authorized origin with native expiry and no port migration or proxy credentials. Temporary windows support external resources without profiles or offers. Disable clears site data, Forget removes logins.

Only toolbar saves/fills. Same-origin main-frame submit may stage a bounded one-minute candidate, exposing eligibility alone. Offer Remember after same-origin user POST, full response chain issuing transferable cookie and landing without visible password field. Carry accepted session with credentials unchecked. Decline writes nothing. Use key menu elsewhere.

Confirm replacement. Check current document, form destination and visible fields in isolated world. Never submit, fill third-party frames/second factors or import deployment secrets. Require OS encryption and honor logout/revocation. [Titlebar](host-application-titlebar.md) owns controls/recovery. Test `outline-style: none`, stable border and focus contrast across themes in Electron.

# Boundaries

Session owns authorization, mode and route/forward scope. B-level protection excludes iframe substitutes and Remote Browser Isolation claims.

# Evidence

- `redeven:desktop/src/shared/desktopShellWebServiceWindowIPC.ts:1` - Source.
- `redeven:desktop/scripts/check-managed-service-logins.mjs` uses isolated OS account, verified Runtime and upstream Magpie.
- `redeven:desktop/scripts/check-web-service-reserved-path.mjs` checks disclosure across themes, four locales, two widths, keyboard, copy, redirects and ordinary 404s.
