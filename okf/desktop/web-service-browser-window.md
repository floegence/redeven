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

Project the original service origin and current app path, never listener ports, private hosts, `/pf/<id>`, Forward IDs, tickets or bootstrap routes. [Managed opening](../architecture/managed-web-service-opening.md) owns first navigation. Browser presentation has no Ask Flower. Respect app context menus; unhandled editable/selected text gets native edit/copy, empty background gets none.

Marked upstream failure shows connected Environment versus unresponsive service and requested port, with details collapsed. Reload/Reconnect explicitly retry the same authorized target; repeated failure points to logs. No automatic reauthorization/restart. Auth rejection uses entrance-specific recovery. Application presentation hides addresses but shares forward admission, routing, partition, reuse and teardown.

Only main-document HTTP 404 with Runtime's `X-Redeven-Proxy-Error: port-forward-reserved-path` gets the scriptless localized explanation. Strip app-supplied proxy-error headers; ordinary 404s and marked subresources do not replace content. Closed details disclose reason and projected address including path/query/fragment. Only the current host document can copy it. Toolbar alone edits address; no retry/direct/system-browser action. Theme/locale preserve explanation; new navigation resumes browsing. No access-mode change or nested Env access.

### Remembering a managed service login

Only a fixed entrance from trusted Env root over native local bridge, at the exact `pf-<forward>.localhost` origin, may remember login. Bind profile to Desktop user data, Environment/account, independently identified managed instance, forward, target and hostname. Names/ports grant nothing. Other routes stay temporary; system browsers own their login data.

Site persistence and saved credentials require separate opt-ins. Transfer only live host-only persistent app cookies from the authorized origin, not proxy credentials. Storage follows native origin/expiry and never migrates on port change. Temporary opening bypasses remembered profile; disabling clears site data, forgetting removes logins. Sites needing external resources can reopen temporarily.

Toolbar alone saves/fills. A same-origin main-frame submit can stage a bounded one-minute candidate; toolbar receives eligibility, not values. Ordinary Remember offer needs user submission, same-origin POST and complete response chain issuing a transferable cookie, and a landing page without visible password field. Accepting carries the session; saving credentials is separately unchecked. Decline writes neither. No offer in temporary windows. Key menu handles other sites.

Confirm replacement. Isolated-world fill verifies current document, form destination and visible fields; never submit, fill third-party frames/second factors or import deployment secrets. OS-backed encryption only, no plaintext fallback. Logout/revocation stand. [Application titlebar](host-application-titlebar.md) owns controls and recovery. Electron checks `outline-style: none`, stable border and focus contrast across themes, not computed outline width alone.

# Boundaries

This B-level protected window is not Remote Browser Isolation. An iframe is not an equivalent boundary. Browser authorization and persisted access mode belong to the session contract; no new route or broader forward identity.

# Evidence

- `redeven:desktop/src/shared/desktopShellWebServiceWindowIPC.ts:1` - Source.
- `redeven:desktop/scripts/check-managed-service-logins.mjs` - Dedicated product qualification using an isolated OS account, a verified Runtime bundle and the upstream Magpie executable.
- `redeven:desktop/scripts/check-web-service-reserved-path.mjs` - Collapsed and expanded native rendering across published themes, four locales and two widths, keyboard disclosure, address copying, redirect handling and ordinary application 404 preservation.
