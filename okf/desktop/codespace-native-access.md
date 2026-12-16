---
type: Runtime Contract
title: Native Desktop CodeSpace access
tags: [desktop, codespace, security, transport]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Desktop owns CodeSpace window/profile/loopback listener/route; Runtime owns editor generation/permissions/AccessGate. Only the trusted environment root submits `loading`/`open` with a DNS-safe CodeSpace ID. [Window status surfaces](../ui/window-status-surfaces.md) owns presentation.

# Contract

- One owner manages loading through cleanup. Theme refresh preserves focus. Localize route and navigation failures separately, omitting credentials, raw exceptions and error URLs.
- Hash stable Environment/resource identity including relevant control plane/user into profiles. On port conflict avoid the occupant and keep the origin. Open external links in the system browser.
- Reuse private Local UI bridge/token. Exclude extra Runtime, SSH forwards, public fallback and certificate bypass. Keep passwords ephemeral and out of editor storage, URLs and logs.
- Resolve running editors only. Require full effective read/write/execute and AccessGate. Return generation and Runtime `access_cookie_name`. Flowersec adapts HTTP/Duplex. Redeven routes and authorizes without request or terminal replay.

# Boundaries

Current protocol and published manifests govern compatibility. Exercise real Electron session acquisition through the [private bridge policy](../security/plugin-platform-integration-security.md) and global hook. Verify handoff, readiness, redirects, Workers, Service Workers, WebSockets and unauthenticated denial. HTTP covers generation, authority, bytes, upgrades, cookies and origin conflicts.

# Evidence

- `redeven:desktop/src/main/codespaceNativeWindows.ts` - Source.
- `redeven:desktop/src/main/codespaceNativeWindows.test.ts` - Tests.
- `redeven:desktop/scripts/check-codespace-native-electron.mjs` supervises descriptor/forwarding. Build embeds first. From `desktop`, `--real-editor` builds a Local UI fixture for real private workbench load, save, terminal and reopen. Optional `REDEVEN_CODE_SERVER_BIN` selects a published editor and `REDEVEN_NATIVE_ACCEPTANCE_REPORT` retains results/cleanup.
