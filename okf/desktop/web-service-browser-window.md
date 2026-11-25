---
type: Runtime Contract
title: Desktop Web Service browser window
tags: [desktop, managed-services, security, ui]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Desktop owns protected target views, toolbar, navigation and cleanup over Runtime-authorized Web Service routes. Invalid navigation rejects, while marked upstream failure offers local retry without reauthorizing or restarting the app. When the trusted Desktop Shell bridge is present, Env App requests a semantic Web Service window instead of creating a renderer popup.

# Contract

The address field always projects the protected route back onto the user's original service origin and current application path; it must not expose Runtime listener ports, private hostnames, `/pf/<id>` prefixes, forward identities, boot routes, entry tickets, or other transport details.

[Managed opening](../architecture/managed-web-service-opening.md) owns the response and first-navigation boundary.

In browser presentation, neither the toolbar nor the native context menu offers Ask Flower. Service pages own their custom context menus. For unhandled right-clicks, Desktop offers native text editing or selection copying and shows no menu on an empty background.

For a marked upstream failure, the browser shows the Runtime terminal mark and the requested service port. A solid request line and interrupted return line distinguish a connected Environment from an unresponsive service. At narrow widths the route sits above the actions. The full service origin and checks stay in a native, initially closed disclosure. Reload and Reconnect retry the same authorized target with in-place feedback; another marked failure on that target directs the user to the service logs. No automatic retry or service restart is implied. Authentication rejections keep their entrance-specific recovery; application windows do not expose service addresses.

A Runtime-rejected reserved path keeps HTTP 404 and carries
`X-Redeven-Proxy-Error: port-forward-reserved-path`. The browser presentation
replaces only a marked main-document response with a localized, scriptless
explanation using published Floe window-status assets. The initial view shows a
short title without a primary action. A native, initially collapsed View details disclosure
reveals the reason, original service address with its current path, query and
fragment, and Copy address. It does not suggest retries or direct access. The toolbar
remains the sole address editor. Copy uses the host-projected address and acknowledges
completion in place. Only the exact current host document can request this action.
Theme/language refresh retains the explanation; navigating
to another address restores ordinary browsing. System-browser opening is disabled
on this page because the same protected route would reject it again.

Runtime strips its proxy-error header from application responses. Unmarked
application 404s and marked subresource responses never replace the document.
Env UI/API isolation and the saved access mode remain unchanged. This does not
add nested Env access or an automatic loopback fallback.

The semantic forward-window request optionally selects `presentation: application`. The same forward admission, isolated partition, request routing, window reuse, and teardown remain authoritative.

### Remembering a managed service login

Only a fixed entrance opened from the trusted Environment root, on a native local bridge with its exact `pf-<forward>.localhost` origin, offers device-local login controls. The ready Runtime response identifies the managed instance independently of bootstrap recovery. The profile binds Desktop user data, Environment/account, instance, forward, target and protected hostname. A different identity cannot select it even when names or ports match. Other routes retain temporary browsing. System browsers own their own login information.

Remembering site data and saving credentials are independent opt-ins. A remembered Chromium partition accepts the current protected origin, not credentials for a new proxy session. On opt-in, only live, host-only, persistent application cookies may transfer from the same authorized origin; browser storage keeps its native origin and expiry rules. The transport port may change: origin-bound storage does not migrate. Sites that need external resources can reopen temporarily. Disabling persistence clears site data; temporary opening from the service list never opens the remembered profile first. Forgetting the service also removes its saved logins.

Only trusted toolbar actions save or fill a credential. A same-origin main-frame form submission can offer a bounded, short-lived candidate; the toolbar receives eligibility, never values. Saving a replacement needs confirmation. Sandboxed isolated-world filling respects the current document, form destination and visible login fields; it never submits, imports deployment secrets, fills third-party frames, or completes a second factor. Credentials use OS-backed encryption under Desktop user data; a missing secure backend does not enable plaintext storage. Application logout and access revocation remain authoritative.

On an ordinary first sign-in, Desktop offers **Remember** or **Not now** in its own toolbar, without a preliminary key-menu action. The offer requires a user-submitted login form, its same-origin POST and completed response chain, a live transferable cookie issued by that chain, and a landing document without a visible password field. Accepting carries the current session forward; saving the submitted credential additionally requires a separate, initially unchecked choice. Declining writes neither. A candidate expires after one minute without forcing a decision about site data. Temporary windows never offer either action. The key menu remains available for sites that do not expose this flow.

The [application titlebar contract](host-application-titlebar.md) owns control layout, backend command routing and recovery presentation.

Electron qualification checks that the compound address boundary has no visible
outline by asserting `outline-style: none`, alongside stable border width and
focus contrast across every published theme. Chromium may report a nonzero
computed outline width even when that outline is disabled.

# Boundaries

Desktop isolation is a B-level browsing surface over Redeven's existing authorized route; it is not Remote Browser Isolation and does not claim a general-purpose browser security boundary. Redeven must not label a same-page iframe as complete isolated browsing, copy a reusable RBI implementation into this repository, or bypass the published-dependency policy to obtain one.

System-browser authorization and the persisted access-mode decision remain owned by the session contract; a window cannot create a new route or broaden a forward identity.

# Evidence

- `redeven:desktop/src/shared/desktopShellWebServiceWindowIPC.ts:1` - Source.
- `redeven:desktop/scripts/check-managed-service-logins.mjs` - Dedicated product qualification using an isolated OS account, a verified Runtime bundle and the upstream Magpie executable.
- `redeven:desktop/scripts/check-web-service-reserved-path.mjs` - Collapsed and expanded native rendering across published themes, four locales and two widths, keyboard disclosure, address copying, redirect handling and ordinary application 404 preservation.
