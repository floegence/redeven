---
type: Runtime Contract
title: Desktop Web Service browser window
tags: [desktop, managed-services, security, ui]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

With a trusted Desktop Shell bridge, Env App requests a Web Service window. Desktop owns protected views, toolbar, navigation and cleanup on Runtime-authorized routes. Reject invalid navigation. Retry marked failures locally without reauthorization or app restart.

# Contract

Show original service origin/current path. Hide listeners, private hosts, `/pf/<id>`, Forward IDs, tickets and bootstrap routes. [Managed opening](../architecture/managed-web-service-opening.md) owns first navigation. Omit Ask Flower. Respect app menus. Native fallback offers edit/copy for editable/selected text only.

For marked failures distinguish connected Environment from unresponsive service. Show requested port and collapse details. Reload/Reconnect retry same authorized target explicitly. Point repeated failures to logs. Recover auth by entrance. Application mode hides addresses but shares admission, route, partition, reuse and teardown.

Strip app proxy-error headers. Only Runtime `X-Redeven-Proxy-Error: port-forward-reserved-path` on main-document HTTP 404 replaces content with scriptless localized explanation. Collapse reason and projected path/query/fragment. Restrict copy to current host document, edits to toolbar. Exclude retry, direct/system browser, mode change and nested Environment access. Preserve through theme/locale changes until navigation.

### Remembering a managed service login

Require fixed entrance from trusted Env root over native local bridge at exact `pf-<forward>.localhost` origin. Bind Desktop user data, Environment/account, independently verified instance, forward, target and hostname. Names/ports grant nothing. Other routes stay temporary. System browsers own logins.

Opt into site persistence and credentials separately. Transfer only live host-only persistent app cookies from authorized origin. Exclude proxy credentials. Honor native origin/expiry without port migration. Temporary windows bypass profiles and offers, supporting external resources. Disable clears site data. Forget removes logins.

Only toolbar saves/fills. Same-origin main-frame submit may stage a bounded one-minute candidate. Expose eligibility only. Offer Remember after user same-origin POST, complete response chain issuing transferable cookie and landing without visible password field. Acceptance carries session, credential option unchecked. Decline writes nothing. Key menu handles other sites.

Confirm replacement. Verify current document, form destination and visible fields in isolated world. Never submit, fill third-party frames/second factors or import deployment secrets. Require OS encryption. Respect logout/revocation. [Titlebar](host-application-titlebar.md) owns controls/recovery. Electron checks `outline-style: none`, stable border and focus contrast across themes.

# Boundaries

B-level protection excludes iframe substitutes and Remote Browser Isolation claims. Session owns browser authorization and persisted mode. Keep route and forward scope.

# Evidence

- `redeven:desktop/src/shared/desktopShellWebServiceWindowIPC.ts:1` - Source.
- `redeven:desktop/scripts/check-managed-service-logins.mjs` uses isolated OS account, verified Runtime and upstream Magpie.
- `redeven:desktop/scripts/check-web-service-reserved-path.mjs` covers native disclosure across themes, four locales and two widths, keyboard, copying, redirects and ordinary 404s.
