---
type: Runtime Contract
title: Native Desktop CodeSpace access
tags: [desktop, codespace, security, transport]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Desktop owns CodeSpace window, profile, loopback listener and route. Runtime owns editor generation, permissions and AccessGate. Require the running editor. Only trusted Environment root sends `loading`/`open` with DNS-safe ID. See [status](../ui/window-status-surfaces.md).

# Contract

- One owner handles loading through cleanup. Preserve focus on theme refresh. Localize route/navigation failures separately. Hide credentials, exceptions and error URLs.
- Hash stable Environment/resource identity with relevant control plane/user into profiles. On port conflict preserve origin and occupant. Open external links in system browser.
- Reuse private Local UI bridge/token without extra Runtime, SSH forwards, public fallback or certificate bypass. Keep passwords ephemeral and outside storage, URLs and logs.
- Require full read/write/execute and AccessGate. Return generation and Runtime `access_cookie_name`. Flowersec adapts HTTP/Duplex. Redeven authorizes and routes without request/terminal replay.

# Boundaries

Use current protocol and published manifests. Test real Electron acquisition via [private bridge](../security/plugin-platform-integration-security.md) and global hook. Verify handoff, readiness, redirects, Workers, Service Workers, WebSockets and auth denial. Test HTTP generation, authority, bytes, upgrades, cookies and origin conflicts.

# Evidence

- `redeven:desktop/src/main/codespaceNativeWindows.ts` - Source.
- `redeven:desktop/src/main/codespaceNativeWindows.test.ts` - Tests.
- `redeven:desktop/scripts/check-codespace-native-electron.mjs` checks descriptors/forwarding. Build embeds first. Run `--real-editor` from `desktop` for private Local UI load, save, terminal and reopen. `REDEVEN_CODE_SERVER_BIN` selects published editor, `REDEVEN_NATIVE_ACCEPTANCE_REPORT` retains results/cleanup.
